// Illustrations for the explainer.
//
// Each figure is a small canvas with a couple of controls. They are here to
// change what a reader can infer, not to decorate: the D-score figure exists to
// show that the label does not move when the evidence does, and the GRT and
// capacity figures exist to show what their parameters mean before anyone is
// asked to read an estimate of one.
//
// Nothing here is an analysis. Every number on this page that describes the
// reader comes from R; these draw idealised distributions from closed-form
// expressions so they can run at 60fps on a slider drag.
//
// Colours are read from the live stylesheet rather than hardcoded, so the
// figures follow msbensite's light and dark themes without a second palette.

// Where the face images live, as a directory prefix. The default is the
// standalone preview's layout, where they sit beside this file; the deployed
// page sets `data-iat-assets` on <html> to point at the site's own asset tree.
// That one attribute is the whole difference between the two layouts.
const FACE_BASE = document.documentElement.dataset.iatAssets ?? 'stimuli/faces/';

const TAU = Math.PI * 2;

/** Pull the theme colours off a probe element so canvas matches the CSS. */
function theme(host) {
  const cs = getComputedStyle(host);
  const probe = document.createElement('span');
  probe.style.display = 'none';
  host.appendChild(probe);
  const read = (cls) => {
    probe.className = cls;
    return getComputedStyle(probe).color;
  };
  const t = {
    ink: cs.color || '#333',
    grid: read('fig-grid'),
    axis: read('fig-axis'),
    a: read('fig-a'),
    b: read('fig-b'),
    aFill: read('fig-a-fill'),
    bFill: read('fig-b-fill'),
    accent: read('fig-accent'),
    warn: read('fig-warn'),
  };
  probe.remove();
  return t;
}

// getBoundingClientRect forces a synchronous layout. The animated figures
// redraw many times a second, and on a page this long that was enough to
// saturate the main thread: the browser fell back to throttling every timer on
// the page to roughly 1 Hz, which stalled the task itself. Measure once, and
// again only when the window has actually resized.
let layoutDirty = true;
window.addEventListener('resize', () => { layoutDirty = true; });

/** Device-pixel-ratio aware canvas sizing, measured lazily. */
function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  // Pin the CSS height on first use. Assigning canvas.height in JS overrides
  // the element's intrinsic size, so measuring with getBoundingClientRect on
  // the next pass returns the value this function just wrote -- the box grows a
  // little on every redraw. Fixing the CSS height breaks that feedback.
  if (!canvas.style.height) {
    canvas.style.height = `${canvas.getAttribute('height') || 200}px`;
  }
  if (layoutDirty || !canvas._fitW) {
    const rect = canvas.getBoundingClientRect();
    canvas._fitW = rect.width;
    canvas._fitH = rect.height;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas._fitW, canvas._fitH);
  return { ctx, w: canvas._fitW, h: canvas._fitH };
}

// A canvas inside a tab panel measures zero until its panel is shown, so a
// freshly revealed figure has to re-measure once.
export function invalidateLayout() { layoutDirty = true; }

// Shifted lognormal: the shape real response times actually take, and the
// reason a mean difference is not the whole story.
function lognorm(x, shift, mu, sigma) {
  const z = x - shift;
  if (z <= 0) return 0;
  return Math.exp(-((Math.log(z) - mu) ** 2) / (2 * sigma * sigma))
    / (z * sigma * Math.sqrt(TAU));
}

function drawAxes(ctx, w, h, pad, t, xLabel) {
  ctx.strokeStyle = t.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, h - pad);
  ctx.lineTo(w - pad / 2, h - pad);
  ctx.stroke();
  if (xLabel) {
    ctx.fillStyle = t.axis;
    ctx.font = '12px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(xLabel, w - pad / 2, h - pad + 16);
  }
}

// ---------------------------------------------------------------- shared

/**
 * A legend tying a curve's colour to the stimulus combinations it came from.
 *
 * Drawn as a row above the canvas rather than floated over each curve. The
 * means figure can pin a chip to a single marker because a mean is one point;
 * these figures draw overlapping distributions, and chips positioned over them
 * collide with each other as soon as the two distributions come close.
 */
function comboLegend(groups) {
  return `<div class="combo-legend">`
    + groups.map((g) => `
      <div class="legend-group">
        <span class="legend-swatch is-${g.tone}"></span>
        <span class="legend-title">${g.title}</span>
        <span class="legend-combos">${g.rows.map((r) => `
          <span class="chip-row">
            ${r.face ? `<img src="${FACE_BASE}${r.face}.jpg" alt="">` : ''}
            ${r.word ? `<span class="chip-word is-${r.tone}">${r.word}</span>` : ''}
          </span>`).join('')}</span>
      </div>`).join('')
    + `</div>`;
}

// The two IAT pairings, used by every figure that draws them.
const PAIRING_LEGEND = [
  { tone: 'a', title: 'compatible',
    rows: [{ face: 'yf2', word: 'Good', tone: 'good' },
           { face: 'om1', word: 'Bad', tone: 'bad' }] },
  { tone: 'b', title: 'incompatible',
    rows: [{ face: 'yf2', word: 'Bad', tone: 'bad' },
           { face: 'om1', word: 'Good', tone: 'good' }] },
];

// ---------------------------------------------------------------- one trial

/**
 * A single IAT trial, played slowly enough to watch.
 *
 * It cycles compatible and incompatible pairings on the same item so the only
 * thing that changes between them is which key the item belongs to.
 */
export function iatTrialDemo(host) {
  // Real stimuli, not descriptions of them: the point of showing a trial is
  // that the reader sees what a participant saw.
  const ITEMS = [
    { face: 'om1', level: 'old' },
    { word: 'Happy', level: 'positive' },
    { face: 'yf2', level: 'young' },
    { word: 'Grief', level: 'negative' },
    { face: 'of3', level: 'old' },
    { word: 'Cheer', level: 'positive' },
    { face: 'ym1', level: 'young' },
    { word: 'Hate', level: 'negative' },
  ];

  const el = document.createElement('div');
  el.className = 'trial-demo';
  el.innerHTML = `
    <div class="trial-rule">
      <div class="trial-side" data-side="left">
        <kbd>E</kbd>
        <span class="cat"><span class="cat-age">young</span></span>
        <span class="cat-or">or</span>
        <span class="cat-slot" data-slot="left"></span>
      </div>
      <div class="trial-side" data-side="right">
        <kbd>I</kbd>
        <span class="cat"><span class="cat-age">old</span></span>
        <span class="cat-or">or</span>
        <span class="cat-slot" data-slot="right"></span>
      </div>
    </div>
    <div class="trial-stage">
      <div class="trial-arrow" data-dir=""></div>
      <div class="trial-item"></div>
    </div>`;
  host.appendChild(el);

  const slots = {
    left: el.querySelector('[data-slot="left"]'),
    right: el.querySelector('[data-slot="right"]'),
  };
  const mk = (text, val) => {
    const n = document.createElement('span');
    n.className = 'cat-val';
    n.dataset.val = val;
    n.textContent = text;
    return n;
  };
  slots.left.appendChild(mk('good', 'positive'));
  slots.right.appendChild(mk('bad', 'negative'));

  const item = el.querySelector('.trial-item');
  const arrow = el.querySelector('.trial-arrow');

  let i = 0;
  let compatible = true;
  let stopped = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /**
   * Swap the two valence words between the sides, visibly.
   *
   * FLIP: measure where they are, move them in the DOM, put them back where
   * they started with a transform, then release. The reader sees them travel
   * rather than teleport, which is the whole point of showing the switch.
   */
  async function swapValence() {
    const a = slots.left.firstElementChild;
    const b = slots.right.firstElementChild;
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();

    el.classList.add('is-swapping');
    slots.left.appendChild(b);
    slots.right.appendChild(a);

    const na = a.getBoundingClientRect();
    const nb = b.getBoundingClientRect();
    a.style.transition = b.style.transition = 'none';
    a.style.transform = `translate(${ra.left - na.left}px, ${ra.top - na.top}px)`;
    b.style.transform = `translate(${rb.left - nb.left}px, ${rb.top - nb.top}px)`;
    void a.offsetWidth;  // flush, so the transition has a start state

    a.style.transition = b.style.transition =
      'transform 820ms cubic-bezier(.68,-0.5,.3,1.5)';
    a.style.transform = b.style.transform = 'translate(0, 0)';

    await sleep(900);
    a.style.transition = b.style.transition = '';
    el.classList.remove('is-swapping');
  }

  async function loop() {
    while (!stopped) {
      const it = ITEMS[i % ITEMS.length];
      arrow.dataset.dir = '';
      item.innerHTML = it.face
        ? `<img class="trial-face" src="${FACE_BASE}${it.face}.jpg" alt="a face">`
        : `<span class="trial-word">${it.word}</span>`;

      await sleep(720);
      if (stopped) return;

      // Which side this item belongs to under the current pairing.
      const leftCats = compatible ? ['young', 'positive'] : ['young', 'negative'];
      const dir = leftCats.includes(it.level) ? 'left' : 'right';
      arrow.dataset.dir = dir;

      await sleep(950);
      if (stopped) return;

      i += 1;
      if (i % ITEMS.length === 0) {
        arrow.dataset.dir = '';
        item.innerHTML = '';
        await sleep(250);
        if (stopped) return;
        compatible = !compatible;
        await swapValence();
      }
    }
  }

  loop();
  return () => { stopped = true; };
}

// ---------------------------------------------------------------- D-score

/**
 * Where a D-score comes from, and what it does when the evidence thins.
 *
 * Two controls: how much slower the incompatible block really is, and how many
 * trials it was measured on. The point estimate and its label are driven by the
 * first. The interval is driven by the second -- and the label is not.
 */
/**
 * The arithmetic, and nothing else.
 *
 * Two averages, a subtraction, a division, a label. No distributions: this
 * figure is here so the reader can see exactly how little goes into the number
 * before being shown what was thrown away to get it.
 */
export function dscoreMeansFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <div class="means-wrap">
      <div class="combo-chip" data-which="compat">
        <div class="chip-title">compatible</div>
        <div class="chip-row">
          <img src="${FACE_BASE}yf2.jpg" alt=""><span class="chip-word is-good">Good</span>
        </div>
        <div class="chip-row">
          <img src="${FACE_BASE}om1.jpg" alt=""><span class="chip-word is-bad">Bad</span>
        </div>
      </div>
      <div class="combo-chip" data-which="incompat">
        <div class="chip-title">incompatible</div>
        <div class="chip-row">
          <img src="${FACE_BASE}yf2.jpg" alt=""><span class="chip-word is-bad">Bad</span>
        </div>
        <div class="chip-row">
          <img src="${FACE_BASE}om1.jpg" alt=""><span class="chip-word is-good">Good</span>
        </div>
      </div>
      <canvas class="figure-canvas" height="110"></canvas>
      <div class="axis-label">average response time (ms)</div>
    </div>
    <div class="figure-controls">
      <label>Difference
        <input type="range" id="dm-effect" min="-160" max="260" value="110" step="5">
        <output id="dm-effect-out"></output>
      </label>
    </div>
    <div class="sum" id="dm-sum"></div>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const effect = el.querySelector('#dm-effect');
  const sum = el.querySelector('#dm-sum');
  const chips = {
    compat: el.querySelector('[data-which="compat"]'),
    incompat: el.querySelector('[data-which="incompat"]'),
  };
  const t = theme(el);

  const BASE = 672;   // mean latency under the compatible pairing, ms
  const SPREAD = 180; // how variable the latencies are, ms
  const LO = 470, HI = 990;

  /**
   * What the score says, without the comparative that hides the point.
   *
   * "preference for young over old" reads as a ranking of two groups. What the
   * number actually reflects is an association running in one direction, and
   * the measure cannot say which of two readings produced it: a positive bias
   * toward one category, or a negative bias against the other. Both give the
   * same score, so both are named.
   */
  function label(d) {
    const a = Math.abs(d);
    if (a < 0.15) return 'little to no measured association';
    const strength = a < 0.35 ? 'slight' : a < 0.65 ? 'moderate' : 'strong';
    // The compatible pairing here is young+good / old+bad, so a positive score
    // means that arrangement was the easier one.
    const [pos, neg] = d > 0 ? ['young', 'old'] : ['old', 'young'];
    return `${strength} — a positive bias toward ${pos}, `
      + `or a negative bias against ${neg}`;
  }

  function draw() {
    const shift = +effect.value;
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pad = 34;
    const x2px = (x) => pad + ((x - LO) / (HI - LO)) * (w - pad * 1.6);
    const y = h - 40;

    ctx.strokeStyle = t.axis;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, y); ctx.lineTo(w - pad * 0.6, y); ctx.stroke();

    // The gap, drawn from whichever marker is on the left.
    if (shift !== 0) {
      const a = x2px(Math.min(BASE, BASE + shift));
      const b = x2px(Math.max(BASE, BASE + shift));
      ctx.strokeStyle = t.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a, y + 14); ctx.lineTo(b, y + 14); ctx.stroke();
      [a, b].forEach((x) => {
        ctx.beginPath();
        ctx.moveTo(x, y + 9); ctx.lineTo(x, y + 19); ctx.stroke();
      });
      ctx.fillStyle = t.accent;
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.abs(shift)} ms`, (a + b) / 2, y + 32);
    }

    const dot = (x, colour) => {
      ctx.beginPath();
      ctx.arc(x2px(x), y, 7, 0, TAU);
      ctx.fillStyle = colour; ctx.fill();
      ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = colour;
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(x)} ms`, x2px(x), y - 14);
    };
    dot(BASE, t.a);
    dot(BASE + shift, t.b);

    // The stimulus chips ride above their own marker, so which combination
    // belongs to which average is never left to be inferred.
    const rect = canvas.getBoundingClientRect();
    const wrapRect = canvas.parentElement.getBoundingClientRect();
    const dx = rect.left - wrapRect.left;
    const place = (chip, x) => {
      const cw = chip.offsetWidth || 90;
      const at = dx + x2px(x);
      // Anchored left of the marker by default. When that would overflow, flip
      // to the other side of the same marker rather than sliding away from it --
      // clamping to the figure edge detached the chip from what it labels.
      const left = at + cw + 4 > wrapRect.width ? at - cw : at;
      chip.style.left = `${Math.max(0, left)}px`;
    };
    place(chips.compat, BASE);
    place(chips.incompat, BASE + shift);
    // Stack them when the markers nearly coincide, so neither is hidden.
    const close = Math.abs(x2px(BASE + shift) - x2px(BASE)) < 120;
    chips.incompat.classList.toggle('is-lowered', close);

    const d = shift / SPREAD;
    const sign = shift < 0 ? '−' : '';
    sum.innerHTML = `
      <div class="sum-row"><span>the gap</span>
        <b>${Math.round(BASE + shift)} − ${BASE} = ${sign}${Math.abs(shift)} ms</b></div>
      <div class="sum-row"><span>scaled by how variable your times are</span>
        <b>${sign}${Math.abs(shift)} ÷ ${SPREAD} ms</b></div>
      <div class="sum-row is-result"><span>your score</span>
        <b>D = ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}</b>
        <em>${label(d)}</em></div>
      <div class="sum-note">The score cannot tell those two readings apart. They
        produce the same number.</div>`;
  }

  const sync = () => {
    const v = +effect.value;
    el.querySelector('#dm-effect-out').textContent =
      v === 0 ? 'none' : v > 0 ? `${v} ms slower` : `${-v} ms faster`;
    draw();
  };
  effect.addEventListener('input', sync);
  window.addEventListener('resize', draw);
  sync();
  // Chip placement depends on the face thumbnails having laid out.
  window.addEventListener('load', draw);
}

export function dscoreFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    ${comboLegend(PAIRING_LEGEND)}
    <canvas class="figure-canvas" height="200"></canvas>
    <div class="figure-controls">
      <label>How much slower
        <input type="range" id="d-effect" min="0" max="260" value="110" step="5">
        <output id="d-effect-out"></output>
      </label>
    </div>
    <p class="figure-readout" id="d-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const effect = el.querySelector('#d-effect');
  const readout = el.querySelector('#d-readout');
  const t = theme(el);

  function draw() {
    const shift = +effect.value;
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pad = 30;
    const lo = 350, hi = 1150;
    const x2px = (x) => pad + ((x - lo) / (hi - lo)) * (w - pad * 1.5);

    drawAxes(ctx, w, h, pad, t, 'response time (ms)');

    const peak = 0.0062;
    const curve = (mu, stroke, fill) => {
      // Filled first, outlined second: at low alpha the two distributions
      // overlap legibly, which a pair of thin lines does not.
      ctx.beginPath();
      ctx.moveTo(x2px(lo), h - pad);
      for (let x = lo; x <= hi; x += 3) {
        const y = h - pad - (lognorm(x, 300, Math.log(mu - 300), 0.42) / peak) * (h - pad * 2.2);
        ctx.lineTo(x2px(x), y);
      }
      ctx.lineTo(x2px(hi), h - pad);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.45;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    };

    // The mean of a shifted lognormal, which is where the D-score reads from
    // and is not the mode the eye is drawn to.
    const meanOf = (mu) => 300 + Math.exp(Math.log(mu - 300) + 0.42 * 0.42 / 2);

    const meanLine = (mu, colour, labelText, side) => {
      const m = meanOf(mu);
      ctx.save();
      ctx.strokeStyle = colour;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x2px(m), h - pad);
      ctx.lineTo(x2px(m), pad * 0.7);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = colour;
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = side;
      ctx.fillText(labelText, x2px(m) + (side === 'right' ? -4 : 4), pad * 0.7 - 4);
    };

    curve(620, t.a, t.aFill);
    curve(620 + shift, t.b, t.bFill);
    meanLine(620, t.a, 'mean', 'right');
    meanLine(620 + shift, t.b, 'mean', 'left');

    ctx.font = '12px Inter, sans-serif';
    ctx.textAlign = 'left';

    readout.innerHTML =
      `Each of those two numbers was an average over every trial in its block. `
      + `This is what they were averaging. The dashed lines are the two values `
      + `the score was built from — the rest of each distribution was discarded to get `
      + `them.`;
  }

  const sync = () => {
    el.querySelector('#d-effect-out').textContent = `${effect.value} ms`;
    draw();
  };
  effect.addEventListener('input', sync);
  window.addEventListener('resize', draw);
  sync();
}

/**
 * What the label does when the evidence changes, which is nothing.
 *
 * Twelve simulated sessions from one unchanging person at each of two session
 * lengths. The estimate scatters at the short length and settles at the long
 * one; the verbal label is printed from each estimate, so it scatters too --
 * and nothing in the output tells the reader which scatter they are looking at.
 *
 * This replaced a slider on the distribution figure above. The slider moved an
 * interval, and an interval is precisely the thing the published score does not
 * report, so it illustrated the fix rather than the problem.
 */
export function labelStabilityFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <canvas class="figure-canvas" height="230"></canvas>
    <div class="figure-controls">
      <button class="button figure-button" id="ls-resample">Run them again</button>
    </div>
    <p class="figure-readout" id="ls-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const readout = el.querySelector('#ls-readout');
  const t = theme(el);

  const TRUE_D = 0.47;
  const ROWS = [{ n: 20, label: '20 trials per block' },
                { n: 400, label: '400 trials per block' }];
  const BANDS = [
    { to: 0.15, name: 'little to none' },
    { to: 0.35, name: 'slight' },
    { to: 0.65, name: 'moderate' },
    { to: 1.6, name: 'strong' },
  ];
  const bandOf = (d) => BANDS.findIndex((b) => Math.abs(d) < b.to);

  let draws = [];
  const resample = () => {
    // Sampling error of a standardised mean difference is about sqrt(2/n).
    draws = ROWS.map((r) => Array.from({ length: 12 }, () => {
      const z = (Math.random() + Math.random() + Math.random()
        + Math.random() - 2) * 1.2;
      return TRUE_D + z * Math.sqrt(2 / r.n);
    }));
  };

  function draw() {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const padL = 18, padR = 14;
    const x2px = (d) => padL + (d / 1.3) * (w - padL - padR);

    // Label bands behind everything, so a dot's label can be read off position.
    let from = 0;
    BANDS.forEach((b, i) => {
      ctx.fillStyle = i % 2 ? t.aFill : t.bFill;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(x2px(from), 26, x2px(b.to) - x2px(from), h - 46);
      ctx.globalAlpha = 1;
      ctx.fillStyle = t.axis;
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'center';
      const mid = (x2px(from) + x2px(Math.min(b.to, 1.3))) / 2;
      ctx.fillText(b.name, mid, 18);
      from = b.to;
    });

    // The person does not change between rows.
    ctx.strokeStyle = t.accent;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x2px(TRUE_D), 26);
    ctx.lineTo(x2px(TRUE_D), h - 20);
    ctx.stroke();
    ctx.setLineDash([]);

    const counts = [];
    ROWS.forEach((r, ri) => {
      const y = 62 + ri * 78;
      ctx.fillStyle = t.axis;
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(r.label, padL, y - 20);

      const seen = new Set();
      draws[ri].forEach((d, k) => {
        const jitter = ((k % 3) - 1) * 7;
        ctx.beginPath();
        ctx.arc(x2px(Math.max(0, Math.min(1.29, d))), y + jitter, 5, 0, TAU);
        ctx.fillStyle = ri === 0 ? t.bFill : t.aFill;
        ctx.fill();
        ctx.strokeStyle = ri === 0 ? t.b : t.a;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        seen.add(bandOf(d));
      });
      counts.push(seen.size);
    });

    ctx.fillStyle = t.accent;
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('the person', x2px(TRUE_D), h - 6);

    readout.innerHTML =
      `Twelve sessions, one unchanging person. The short sessions produced `
      + `<b>${counts[0]} different verbal labels</b>; the long ones, `
      + `<b>${counts[1]}</b>. Every session prints its label with the same `
      + `confidence, and none of them says how much data it had.`;
  }

  el.querySelector('#ls-resample').addEventListener('click', () => {
    resample(); draw();
  });
  window.addEventListener('resize', draw);
  resample();
  draw();
}

// ---------------------------------------------------------------- same D

/**
 * Two different processes, one D-score.
 *
 * Both panels have the same difference in means, so both produce the same
 * score. One is a uniform slowing; the other is the same average cost arriving
 * entirely in the slow tail. The score cannot distinguish them; the shape of
 * the distribution can.
 */
export function sameScoreFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `${comboLegend(PAIRING_LEGEND)}
    <canvas class="figure-canvas" height="170"></canvas>
    <p class="figure-readout">
      Both panels give <b>D = +0.61</b>. On the left every response is a little
      slower. On the right most are unchanged and a few are very slow. Same
      score, different process.
    </p>`;
  host.appendChild(el);
  const canvas = el.querySelector('canvas');
  const t = theme(el);

  function draw() {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const half = w / 2;

    const panel = (x0, pw, sigmaB, muB, title) => {
      const pad = 24;
      const lo = 350, hi = 1250;
      const x2px = (x) => x0 + pad + ((x - lo) / (hi - lo)) * (pw - pad * 1.5);
      ctx.strokeStyle = t.axis;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + pad, h - 22);
      ctx.lineTo(x0 + pw - pad / 2, h - 22);
      ctx.stroke();

      const peak = 0.0062;
      const curve = (mu, sigma, stroke, fill) => {
        ctx.beginPath();
        ctx.moveTo(x2px(lo), h - 22);
        for (let x = lo; x <= hi; x += 3) {
          const d = lognorm(x, 300, Math.log(mu - 300), sigma);
          ctx.lineTo(x2px(x), (h - 22) - (d / peak) * (h - 54));
        }
        ctx.lineTo(x2px(hi), h - 22);
        ctx.closePath();
        ctx.fillStyle = fill; ctx.globalAlpha = 0.45; ctx.fill(); ctx.globalAlpha = 1;
        ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke();
        // The mean, which is the only feature of these curves the score sees.
        const m = 300 + Math.exp(Math.log(mu - 300) + sigma * sigma / 2);
        ctx.save();
        ctx.strokeStyle = stroke; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x2px(m), h - 22); ctx.lineTo(x2px(m), 22);
        ctx.stroke();
        ctx.restore();
      };
      curve(620, 0.42, t.a, t.aFill);
      curve(muB, sigmaB, t.b, t.bFill);

      ctx.fillStyle = t.axis;
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, x0 + pw / 2, 14);
    };

    // Same mean difference either way: a location shift, or a fatter tail.
    panel(0, half, 0.42, 730, 'everything slower');
    panel(half, half, 0.72, 648, 'a slow tail');
  }

  window.addEventListener('resize', draw);
  draw();
}

// ------------------------------------------------- representational space
/**
 * What an association does, and why it would cost time.
 *
 * Four items in a plain space: the two categories fixed at the sides, the two
 * valences placed between them. With no association every category-valence
 * distance is the same, which is what "knowing the age tells you nothing about
 * the valence" looks like. Raising the association moves the *items*, not the
 * axes: old slides toward bad and young toward good, so two pairs close up and
 * two are pushed apart.
 *
 * The two bars below are the point of the figure. A block of the test puts two
 * items on one key, so each bar is the time for one pairing rule, and the rule
 * whose two items sit closer is the faster one. Their difference is the whole
 * numerator of the D-score, which the reader meets further down the page as a
 * gap between two block means.
 *
 * The distance-to-time step is a stated rule, not a fitted one, and it is one
 * theoretical account rather than a neutral picture. The readout says so,
 * because a figure that quietly asserts a mechanism is the thing this page is
 * arguing against, and it points at the model that does the same thing with
 * parameters estimated from responses: the tug-of-war model of Alaukik, Smith
 * and Kvam (2025), whose geometric framework has the drift-diffusion model as
 * a special case.
 *
 * Replaces representationFigure(), which tilted the two axes instead and so
 * drew discriminability -- close items being confusable, hence slow -- which is
 * the opposite polarity to the association it was captioned as showing.
 */
export function associationFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <canvas class="figure-canvas" height="340"></canvas>
    <div class="figure-controls">
      <label>Association
        <input type="range" id="as-bias" min="-100" max="100" value="0" step="2">
        <output id="as-bias-out"></output>
      </label>
    </div>
    <p class="figure-readout" id="as-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const bias = el.querySelector('#as-bias');
  const readout = el.querySelector('#as-readout');
  const t = theme(el);

  // Degrees each valence item swings toward its associated category at full
  // association. At 50 the close pair sits 40 degrees apart and the far pair
  // 140, which keeps all four labels legible at a phone's width.
  const SWING = 50;
  // The distance-to-time rule. BASE is the latency when nothing is associated,
  // so both bars start equal; SLOPE is milliseconds per unit of distance in
  // units of the layout radius. At full association these give about 700 ms
  // against 800 ms, a difference in the range real IATs report.
  const BASE = 700;
  const SLOPE = 220;
  const rad = (deg) => (deg * Math.PI) / 180;
  const chord = (sepDeg) => 2 * Math.sin(rad(sepDeg) / 2);

  function draw() {
    const b = +bias.value / 100;
    const { ctx, w, h } = fitCanvas(canvas);
    const spaceH = h * 0.62;
    const cx = w / 2, cy = spaceH * 0.52;
    const r = Math.min(w * 0.3, spaceH * 0.36);

    // Categories are fixed; the valences rotate toward whichever category they
    // are associated with. Positive b is old with bad.
    const items = [
      { name: 'old', ang: 180, kind: 'cat' },
      { name: 'young', ang: 0, kind: 'cat' },
      { name: 'bad', ang: 270 - b * SWING, kind: 'val' },
      { name: 'good', ang: 90 - b * SWING, kind: 'val' },
    ];
    const at = (o) => ({
      ...o,
      x: cx + Math.cos(rad(o.ang)) * r,
      y: cy - Math.sin(rad(o.ang)) * r,
    });
    const [old_, young, bad, good] = items.map(at);

    const sep = (p, q) => {
      const d = Math.abs(p.ang - q.ang) % 360;
      return d > 180 ? 360 - d : d;
    };
    // Each pairing rule puts two items on one key. Both of a rule's keys carry
    // the same separation here by symmetry, so one distance describes the rule.
    const compatSep = sep(old_, bad);
    const incompatSep = sep(old_, good);
    const uFlat = chord(90);
    const timeFor = (sepDeg) => BASE + SLOPE * (chord(sepDeg) - uFlat);
    const compatMs = timeFor(compatSep);
    const incompatMs = timeFor(incompatSep);

    // The four joins, drawn under the items. The two that share a key under the
    // compatible rule are solid; the incompatible pair is dashed, so the figure
    // reads as two rules rather than four lines.
    const join = (p, q, colour, dash) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    };
    join(old_, bad, t.a, []);
    join(young, good, t.a, []);
    join(old_, good, t.b, [5, 4]);
    join(young, bad, t.b, [5, 4]);

    [old_, young, bad, good].forEach((p) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, TAU);
      ctx.fillStyle = p.kind === 'cat' ? t.accent : t.axis;
      ctx.fill();
      ctx.font = '13px Inter, sans-serif';
      ctx.fillStyle = t.axis;
      // Labels sit outside the item, along its own radius, so they never cross
      // a join line. A centred label collides with its own dot on the two side
      // items, where the radius is horizontal, so the alignment follows which
      // side of the centre the item is on.
      const cos = Math.cos(rad(p.ang));
      ctx.textAlign = cos > 0.5 ? 'left' : cos < -0.5 ? 'right' : 'center';
      const pad = Math.abs(cos) > 0.5 ? 13 : 18;
      const lx = cx + cos * (r + pad);
      const ly = cy - Math.sin(rad(p.ang)) * (r + pad);
      ctx.fillText(p.name, lx, ly + 4);
    });

    // Two bars: one per pairing rule, on a shared scale.
    const barTop = spaceH + 14;
    const barH = 20;
    const gap = 16;
    const labelW = Math.min(150, w * 0.34);
    const maxMs = BASE + SLOPE * (chord(180) - uFlat);
    const fullW = Math.max(40, w - labelW - 58);
    const bar = (i, ms, label, stroke, fill) => {
      const y = barTop + i * (barH + gap);
      ctx.font = '12px Inter, sans-serif';
      ctx.fillStyle = t.axis;
      ctx.textAlign = 'right';
      ctx.fillText(label, labelW, y + barH * 0.75);
      const bw = (ms / maxMs) * fullW;
      ctx.fillStyle = fill;
      ctx.fillRect(labelW + 10, y, bw, barH);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(labelW + 10, y, bw, barH);
      ctx.textAlign = 'left';
      ctx.fillStyle = t.axis;
      ctx.fillText(`${Math.round(ms)} ms`, labelW + bw + 16, y + barH * 0.75);
    };
    bar(0, compatMs, 'old+bad, young+good', t.a, t.aFill);
    bar(1, incompatMs, 'old+good, young+bad', t.b, t.bFill);

    ctx.font = '12px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = t.grid;
    const diff = incompatMs - compatMs;
    ctx.fillText(
      Math.abs(diff) < 1 ? 'no difference between the two rules'
                         : `difference ${Math.round(Math.abs(diff))} ms`,
      labelW + 10, barTop + 2 * (barH + gap) + 14);

    readout.innerHTML = Math.abs(b) < 0.06
      ? 'Nothing is associated: all four distances are equal, so both pairing '
        + 'rules take the same time and the difference between them is zero.'
      : `<b>${b > 0 ? 'old' : 'young'}</b> now sits close to <b>bad</b>, and `
        + `the rule that puts them on one key is `
        + `<b>${Math.round(Math.abs(diff))} ms</b> faster than the rule that `
        + `splits them. The step from distance to time is a rule stated here, `
        + `not one fitted to anybody's data, and it is one account of the `
        + `effect rather than a neutral picture of it. Done properly, with an `
        + `association parameter estimated from the responses, it is the `
        + `tug-of-war model `
        + `(<a href="#references">Alaukik, Smith &amp; Kvam, 2025</a>).`;
  }

  const sync = () => {
    const b = +bias.value / 100;
    el.querySelector('#as-bias-out').textContent =
      Math.abs(b) < 0.06 ? 'none' : b > 0 ? 'old ↔ bad' : 'young ↔ bad';
    draw();
  };
  bias.addEventListener('input', sync);
  window.addEventListener('resize', draw);
  sync();
}

// ------------------------------------------------- what each method watches

/**
 * General Recognition Theory: the errors are the data.
 *
 * A perception is drawn from one stimulus's distribution, lands somewhere in
 * the space, and whichever quadrant it falls in is the response. Most land in
 * the right one. The ones that do not are not noise to be averaged away -- the
 * pattern of *which* wrong answer you give is what identifies the model.
 *
 * The IAT records accuracy only to penalise it. This records it as the signal.
 */
export function grtSamplingAnim(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  // Three panels: what was on the screen, how it was perceived, and what the
  // data ends up being. A reader seeing only the middle one has to take on
  // trust that the cloud has anything to do with a face and a word.
  el.innerHTML = `
    <div class="stage-nav" role="tablist" aria-label="Build-up"></div>
    <div class="figure-controls" id="cb-cap-row">
      <label>Cost of doing both
        <input type="range" id="cb-cap" min="60" max="145" value="78" step="1">
        <output id="cb-cap-out"></output>
      </label>
    </div>
    <div class="three-panel" id="gs-panels">
      <div class="tp-col">
        <div class="tp-label">on screen</div>
        <div class="tp-stimulus" id="gs-stim"></div>
      </div>
      <div class="tp-col">
        <div class="tp-label">how it was perceived</div>
        <canvas class="figure-canvas" height="250"></canvas>
      </div>
      <div class="tp-col">
        <div class="tp-label">the data</div>
        <div class="anim-side" id="gs-side"></div>
      </div>
    </div>
    <p class="figure-readout" id="gs-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const side = el.querySelector('#gs-side');
  const stimEl = el.querySelector('#gs-stim');
  const readout = el.querySelector('#gs-readout');
  const nav = el.querySelector('.stage-nav');
  const t = theme(el);

  const NAMES = ['young+good', 'young+bad', 'old+good', 'old+bad'];
  // One concrete exemplar per cell, so the left panel shows a real display.
  const EXEMPLAR = [
    { face: 'yf2', word: 'Cheer', tone: 'good' },
    { face: 'yf2', word: 'Grief', tone: 'bad' },
    { face: 'om1', word: 'Happy', tone: 'good' },
    { face: 'om1', word: 'Hate', tone: 'bad' },
  ];
  let shown = null;
  const SHORT = ['y+g', 'y+b', 'o+g', 'o+b'];
  const MEANS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const SD = 0.72;
  const RHO = 0.5;  // the two features are not registered independently here

  const STAGES = [
    { label: '1. One stimulus',
      title: 'The same face, over and over' },
    { label: '2. A decision',
      title: 'The decision line' },
    { label: '3. Two features',
      title: 'The word is there too' },
    { label: '4. The shape',
      title: 'Three ways one cloud can sit' },
    { label: '5. All four',
      title: 'Four stimuli, four answers' },
  ];
  // A hundred trials is plenty to show a pattern, and the animation should
  // finish rather than run forever behind a reader who has moved on.
  const MAX_TRIALS = 100;
  let stage = 0;
  let trialCount = 0;
  let finished = false;
  let dots = [];
  let counts = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
  let which = 2;  // the "old + good" cell, used as the single stimulus
  let seq = 0;    // never reset, so a dot keeps the row it was born in
  // Stage 4 runs the same stimulus under three correlations at once, so it
  // keeps its own stores rather than sharing the single-cloud one.
  const TRI_RHO = [0.65, 0, -0.65];
  let triDots = [[], [], []];

  const gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  };

  function reset() {
    dots = [];
    counts = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
    which = 2;
    shown = null;
    seq = 0;
    trialCount = 0;
    finished = false;
    triDots = [[], [], []];
  }

  function sample(display = true) {
    if (trialCount >= MAX_TRIALS) {
      if (!finished) { finished = true; render(); }
      return;
    }
    trialCount += 1;
    if (stage === 3) {
      // One draw per panel per trial, from the same stimulus under three
      // different correlations.
      TRI_RHO.forEach((r, k) => {
        const z1 = gauss(), z2 = gauss();
        const x = 1 + SD * z1;
        const y = -1 + SD * (r * z1 + Math.sqrt(1 - r * r) * z2);
        triDots[k].push({ x, y, err: !(x > 0 && y <= 0) });
      });
      if (display) shown = { s: 2, resp: 2, x: 1 };
      render();
      return;
    }
    const s = stage >= 4 ? Math.floor(Math.random() * 4) : 2;
    if (display) which = s;
    const [mx, my] = MEANS[s];
    const z1 = gauss(), z2 = gauss();
    // Correlated when the figure is showing a tilted cloud, independent before.
    const rho = stage >= 3 ? RHO : 0;
    const x = mx + SD * z1;
    const y = my + SD * (rho * z1 + Math.sqrt(1 - rho * rho) * z2);
    const resp = (x > 0 ? 2 : 0) + (y > 0 ? 1 : 0);
    if (stage >= 4) counts[s][resp] += 1;
    dots.push({ x, y, s, resp, slot: seq++ });
    // Capped at MAX_TRIALS, so nothing is ever dropped and nothing moves.
    if (display) shown = { s, resp, x };
    render();
  }

  function render() {
    // The shape stage draws three plots where the others draw one, so it is
    // given more of the figure's width.
    el.querySelector('#gs-panels').classList.toggle('is-wide', stage === 3);
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pad = 26;
    const size = Math.min(w - pad * 2, h - 46);
    const ox = (w - size) / 2, oy = 8;
    const u2px = (u) => ox + ((u + 2.7) / 5.4) * size;
    const v2py = (v) => oy + size - ((v + 2.7) / 5.4) * size;

    const axisText = (text, x, y) => {
      ctx.fillStyle = t.axis; ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText(text, x, y);
    };

    if (stage <= 1) {
      // One dimension. Each presentation lands somewhere along "how old does
      // this look", and the distribution is what a single stimulus actually is.
      const y0 = oy + size * 0.58;
      ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(u2px(-2.4), y0); ctx.lineTo(u2px(2.4), y0); ctx.stroke();
      axisText('looks young', u2px(-1.7), y0 + 22);
      axisText('looks old', u2px(1.7), y0 + 22);

      if (stage === 1) {
        ctx.strokeStyle = t.accent; ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(u2px(0), oy + 6); ctx.lineTo(u2px(0), y0 + 8);
        ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = t.accent; ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('you answer "old" to the right of here', u2px(0), oy);
      }

      dots.forEach((d, i) => {
        const err = stage === 1 && d.x <= 0;
        ctx.beginPath();
        ctx.arc(u2px(d.x), y0 - 14 - ((d.slot * 9) % 90), 3.4, 0, TAU);
        ctx.fillStyle = err ? t.b : t.aFill;
        ctx.globalAlpha = err ? 0.95 : 0.55; ctx.fill(); ctx.globalAlpha = 1;
      });
      // The true value of the stimulus, which never moves.
      ctx.beginPath();
      ctx.arc(u2px(1), y0, 5, 0, TAU);
      ctx.fillStyle = t.accent; ctx.fill();
      axisText('the face itself', u2px(1), y0 + 38);
    } else if (stage === 3) {
      // The same stimulus under three correlations, side by side. This is what
      // the rho parameters in a fit actually mean.
      //
      // Each gets its own framed box. Sharing one unbroken canvas, the three
      // read as a single wide plot with dots scattered across it rather than
      // as three separate spaces.
      const gap = 10;
      const pw = (w - gap * 2) / 3;
      const top = 22;
      const psize = Math.min(pw, h - top - 26);
      TRI_RHO.forEach((r, k) => {
        const px = k * (pw + gap) + (pw - psize) / 2, py = top;
        // Centre the window on the stimulus itself rather than on the origin.
        // Anchored at the origin, the cloud sat hard against the right edge and
        // spilled out of frame.
        const SPAN = 3.4;
        const ux = (u) => px + ((u - 1 + SPAN / 2) / SPAN) * psize;
        const vy = (v) => py + psize - ((v + 1 + SPAN / 2) / SPAN) * psize;

        // The frame, and the heading above it.
        ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, psize, psize);
        ctx.fillStyle = r === 0 ? t.axis : (r > 0 ? t.a : t.b);
        ctx.font = '600 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(r > 0 ? 'leaning together' : r < 0 ? 'leaning apart' : 'independent',
                     px + psize / 2, py - 8);

        ctx.strokeStyle = t.grid; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ux(0), py); ctx.lineTo(ux(0), py + psize);
        ctx.moveTo(px, vy(0)); ctx.lineTo(px + psize, vy(0));
        ctx.stroke(); ctx.setLineDash([]);

        triDots[k].forEach((d) => {
          ctx.beginPath();
          ctx.arc(ux(d.x), vy(d.y), 2.8, 0, TAU);
          ctx.fillStyle = d.err ? t.b : t.aFill;
          ctx.globalAlpha = d.err ? 0.9 : 0.5; ctx.fill(); ctx.globalAlpha = 1;
        });

        if (finished) {
          const ang = Math.PI / 4 * Math.sign(r || 1);
          const l1 = SD * Math.sqrt(1 + Math.abs(r)) * 1.9;
          const l2 = SD * Math.sqrt(1 - Math.abs(r)) * 1.9;
          ctx.beginPath();
          for (let a = 0; a <= TAU + 0.01; a += 0.06) {
            const ex = Math.cos(a) * l1, ey = Math.sin(a) * l2;
            ctx.lineTo(ux(1 + ex * Math.cos(ang) - ey * Math.sin(ang)),
                       vy(-1 + ex * Math.sin(ang) + ey * Math.cos(ang)));
          }
          ctx.closePath();
          ctx.strokeStyle = t.accent; ctx.lineWidth = 2.2; ctx.stroke();
        }

        ctx.fillStyle = t.axis;
        ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(r === 0 ? 'rho = 0' : `rho = ${r > 0 ? '+' : ''}${r}`,
                     px + psize / 2, py + psize + 15);
      });
    } else {
      // Two dimensions.
      ctx.strokeStyle = t.grid; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(u2px(0), oy); ctx.lineTo(u2px(0), oy + size);
      ctx.moveTo(ox, v2py(0)); ctx.lineTo(ox + size, v2py(0));
      ctx.stroke(); ctx.setLineDash([]);

      const visible = stage >= 4 ? dots : dots.filter((d) => d.s === 2);
      visible.forEach((d) => {
        // A dot outside its own quadrant is an error, on every stage that has
        // the two decision lines drawn -- not only the last one.
        const err = d.resp !== d.s;
        ctx.beginPath();
        ctx.arc(u2px(d.x), v2py(d.y), 3.2, 0, TAU);
        ctx.fillStyle = err ? t.b : t.aFill;
        ctx.globalAlpha = err ? 0.9 : 0.5; ctx.fill(); ctx.globalAlpha = 1;
      });

      // The contour summarising a cloud. On stage 4 it is the point of the
      // stage; on stage 5 it is drawn once the run finishes, so the reader
      // watches the dots arrive first and sees the ellipse land on top of what
      // they already produced.
      const contour = (mx, my) => {
        const ang = Math.PI / 4;
        const l1 = SD * Math.sqrt(1 + RHO) * 1.9;
        const l2 = SD * Math.sqrt(1 - RHO) * 1.9;
        ctx.beginPath();
        for (let a = 0; a <= TAU + 0.01; a += 0.06) {
          const ex = Math.cos(a) * l1, ey = Math.sin(a) * l2;
          const x = mx + ex * Math.cos(ang) - ey * Math.sin(ang);
          const y = my + ex * Math.sin(ang) + ey * Math.cos(ang);
          if (a === 0) ctx.moveTo(u2px(x), v2py(y)); else ctx.lineTo(u2px(x), v2py(y));
        }
        ctx.closePath();
        ctx.strokeStyle = t.accent; ctx.lineWidth = 2.5; ctx.stroke();
      };
      if (stage >= 4 && finished) MEANS.forEach(([mx, my]) => contour(mx, my));

      const marks = stage >= 4 ? [0, 1, 2, 3] : [2];
      marks.forEach((i) => {
        const [mx, my] = MEANS[i];
        ctx.beginPath();
        ctx.moveTo(u2px(mx) - 5, v2py(my)); ctx.lineTo(u2px(mx) + 5, v2py(my));
        ctx.moveTo(u2px(mx), v2py(my) - 5); ctx.lineTo(u2px(mx), v2py(my) + 5);
        ctx.strokeStyle = i === which ? t.accent : t.axis;
        ctx.lineWidth = 2; ctx.stroke();
      });

      axisText('young', u2px(-1.9), oy + size + 16);
      axisText('old', u2px(1.9), oy + size + 16);
      ctx.save();
      ctx.translate(ox - 4, oy + size / 2); ctx.rotate(-Math.PI / 2);
      axisText('bad', size / 2 - 14, 0);
      axisText('good', -size / 2 + 14, 0);
      ctx.restore();
    }

    renderSide();
    renderStimulus();
  }

  function renderStimulus() {
    if (!shown) {
      stimEl.innerHTML = '<div class="tp-wait">waiting…</div>';
      return;
    }
    const ex = EXEMPLAR[shown.s];
    // Before the word enters the story, only the face is on screen.
    const showWord = stage >= 2;
    const ok = shown.resp === shown.s;
    // Stage 1 has no response at all; stage 2 answers on one feature only.
    const answer = stage === 0 ? null
      : stage === 1 ? (shown.x > 0 ? 'old' : 'young')
      : NAMES[shown.resp];
    const truth = stage <= 1 ? 'old' : NAMES[shown.s];
    const correct = stage <= 1 ? shown.x > 0 : ok;

    stimEl.innerHTML = `
      <div class="tp-screen">
        <img src="${FACE_BASE}${ex.face}.jpg" alt="">
        ${showWord ? `<div class="tp-word is-${ex.tone}">${ex.word}</div>` : ''}
      </div>
      <div class="tp-truth">actually ${truth}</div>
      ${answer ? `<div class="tp-answer ${correct ? 'is-ok' : 'is-err'}">
        you said<br><b>${answer}</b></div>` : ''}`;
  }

  function renderSide() {
    if (stage === 3) {
      // Report the correlation actually present in the dots. "Both features
      // wrong at once" was the obvious thing to count, but at a hundred trials
      // it lands on zero for two of the three panels and shows nothing.
      const pearson = (ds) => {
        if (ds.length < 3) return 0;
        const n = ds.length;
        const mx = ds.reduce((a, d) => a + d.x, 0) / n;
        const my = ds.reduce((a, d) => a + d.y, 0) / n;
        let sxy = 0, sxx = 0, syy = 0;
        ds.forEach((d) => {
          sxy += (d.x - mx) * (d.y - my);
          sxx += (d.x - mx) ** 2; syy += (d.y - my) ** 2;
        });
        return sxy / Math.sqrt(Math.max(sxx * syy, 1e-9));
      };
      side.innerHTML = '<div class="cm-title">correlation in the dots</div>'
        + TRI_RHO.map((r, k) => {
          const obs = pearson(triDots[k]);
          return `<div class="tally-row">
            <span>${r > 0 ? 'positive' : r < 0 ? 'negative' : 'independent'}</span>
            <span class="tally-bar is-signed"><i style="width:${Math.abs(obs) * 50}%;
              ${obs < 0 ? 'right:50%' : 'left:50%'}"></i></span>
            <b>${obs >= 0 ? '+' : '−'}${Math.abs(obs).toFixed(2)}</b></div>`;
        }).join('')
        + `<div class="side-note">${triDots[0].length} trials each. This number `
        + `is what a fitted model reports as <b>rho</b> for that stimulus.</div>`;
      return;
    }
    if (stage < 4) {
      const n = dots.length;
      const errs = stage === 1 ? dots.filter((d) => d.x <= 0).length : 0;
      side.innerHTML = stage === 1
        ? `<div class="cm-title">so far</div>
           <div class="tally-row"><span>presentations</span><b>${n}</b></div>
           <div class="tally-row"><span>called it young</span><b>${errs}</b></div>
           <div class="side-note">Every one of those was the same face.</div>`
        : `<div class="cm-title">so far</div>
           <div class="tally-row"><span>presentations</span><b>${n}</b></div>
           <div class="side-note">One stimulus, a different perception each time.</div>`;
      return;
    }
    const total = counts.flat().reduce((a, b) => a + b, 0);
    side.innerHTML = '<div class="cm-title">stimulus shown → your answer</div>'
      + '<table class="cm"><thead><tr><th></th>'
      + SHORT.map((n) => `<th>${n}</th>`).join('') + '</tr></thead><tbody>'
      + counts.map((row, r) => {
        const rowN = row.reduce((a, b) => a + b, 0) || 1;
        return `<tr><th>${SHORT[r]}</th>` + row.map((v, c) => {
          const p = v / rowN;
          // Correct answers shade blue, mistakes pink. The off-diagonal is the
          // part the method reads, so it should be the part that stands out.
          return `<td class="${r === c ? 'is-hit' : 'is-err'}" `
            + `style="--v:${p.toFixed(2)}">${v}</td>`;
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>'
      + `<div class="side-note">${total} trials. The diagonal is correct; `
      + `everything else is a mistake, and <b>which</b> mistake is the data.`
      + `${finished ? ' The ellipses are the distributions those dots came from.' : ''}`
      + `</div>`;
  }

  const COPY = [
    'One face, shown again and again. Each time, where it lands on "how old '
      + 'does this look" is slightly different — the same stimulus, a different '
      + 'perception. A stimulus is not a point. It is a distribution.',
    'Now you have to commit to an answer, so there is a line, and anything '
      + 'landing left of it gets called young. Most presentations are fine. The '
      + 'ones that stray across are errors, and the rate depends on how far the '
      + 'distribution sits from the line and how wide it is.',
    'The word is on the screen too, so every presentation lands somewhere on '
      + 'both features at once. The distribution becomes a cloud. This is not '
      + 'the space at the top of the page — these axes are how one '
      + 'presentation looked, not how close two ideas sit.',
    'The same stimulus, three ways it could be represented. On the left the two '
      + 'features lean together — when the face looked older the word looked '
      + 'worse. In the middle they are independent and the cloud is round. On '
      + 'the right they lean apart. The ellipses arrive at the end. They are '
      + 'only a summary of where the dots fell. This is what the correlation '
      + 'parameter in a fit is measuring.',
    'All four stimuli, and both lines. Each presentation lands in a quadrant, '
      + 'and that quadrant is your answer. Read off which answers each stimulus '
      + 'produced and you have the confusion matrix — which is the entire input '
      + 'the model gets.',
  ];

  const replay = document.createElement('button');
  replay.className = 'stage-btn is-replay';
  replay.type = 'button';
  replay.textContent = '↻ again';
  replay.addEventListener('click', () => { reset(); render(); });

  STAGES.forEach((st, i) => {
    const b = document.createElement('button');
    b.className = 'stage-btn';
    b.type = 'button';
    b.textContent = st.label;
    b.setAttribute('aria-selected', String(i === 0));
    b.addEventListener('click', () => {
      stage = i;
      reset();
      for (const o of nav.children) o.setAttribute('aria-selected', String(o === b));
      readout.innerHTML = COPY[i];
      render();
    });
    nav.appendChild(b);
  });
  nav.appendChild(replay);

  const capIn = el.querySelector('#cb-cap');
  const capOut = el.querySelector('#cb-cap-out');
  capIn.addEventListener('input', () => {
    cap = +capIn.value / 100;
    capOut.textContent = cap < 0.97 ? 'a real cost'
      : cap > 1.03 ? 'less than predicted' : 'exactly as predicted';
    reset(); render();
  });
  capOut.textContent = 'a real cost';

  readout.innerHTML = COPY[0];
  render();
  // Two clocks. The display tick is slow enough to read a face, a word and an
  // answer; the fill tick runs only on the last stage, where the point is a
  // matrix with enough in it to show a pattern, and nobody needs to watch each
  // trial arrive to get that.
  // One clock for every stage. Dots arrive quickly; the left panel only
  // refreshes every ninth sample, which is slow enough to read a face, a word
  // and an answer without holding the cloud back.
  let tick = 0;
  const timer = setInterval(() => {
    tick += 1;
    sample(tick % 9 === 0);
  }, 70);
  window.addEventListener('resize', render);
  return () => clearInterval(timer);
}

/**
 * Workload capacity, built up from one channel.
 *
 * The hard idea here is not the representation, it is the benchmark. Finishing
 * two things takes longer than finishing one even when nothing interferes, so
 * a raw comparison between conditions sees a cost that is not a capacity
 * limitation. The measurement has to be against what independence predicts,
 * and stage 3 constructs that prediction.
 *
 * This is the AND (exhaustive) task, so the natural object is F(t), the chance
 * you are finished by t, and independence gives F_AB(t) = F_A(t) * F_B(t)
 * directly. The survivor function, S(t) = 1 - F(t), is the OR formulation;
 * it would add machinery this case does not need.
 */
export function capacityBuildUp(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <div class="stage-nav" role="tablist" aria-label="Build-up"></div>
    <div class="figure-controls" id="cb-cap-row" hidden>
      <label>What happened when both were needed
        <input type="range" id="cb-cap" min="60" max="145" value="78" step="1">
        <output id="cb-cap-out"></output>
      </label>
    </div>
    <div class="three-panel" id="cb-panels">
      <div class="tp-col">
        <div class="tp-label">on screen</div>
        <div class="tp-stimulus" id="cb-stim"></div>
      </div>
      <div class="tp-col">
        <div class="tp-label" id="cb-mid-label">one channel at a time</div>
        <canvas class="figure-canvas" height="250"></canvas>
      </div>
      <div class="tp-col">
        <div class="tp-label">the data</div>
        <div class="anim-side" id="cb-side"></div>
      </div>
    </div>
    <p class="figure-readout" id="cb-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const side = el.querySelector('#cb-side');
  const stimEl = el.querySelector('#cb-stim');
  const midLabel = el.querySelector('#cb-mid-label');
  const readout = el.querySelector('#cb-readout');
  const nav = el.querySelector('.stage-nav');
  const t = theme(el);

  // Three conditions share the run on stage 1, so a hundred total left each
  // sample too thin to have a shape. Three hundred gives each about a hundred.
  const MAX_TRIALS = 300;
  // The first few play out slowly enough to watch a process happen; the rest
  // are there to give the histograms their shape and nobody needs to see each
  // one arrive.
  const SLOW_TRIALS = 4;
  const T0 = 0.30;          // non-decision time, seconds
  // Deliberately far apart, so the three distributions are plainly different.
  const RATE_A = 4.0, RATE_B = 1.8;
  // How much slower each channel runs when both must be processed. 1 is the
  // unlimited-capacity benchmark, below 1 is a real cost, above 1 means the
  // channels actually sped up under load.
  //
  // Note what this cannot show. Under AND you answer when the LAST channel
  // finishes, so both-target trials are slower than either single one at every
  // setting. A genuine speed gain from redundancy -- statistical facilitation
  // -- needs an OR task, where you answer when the FIRST channel finishes.
  let cap = 0.78;
  const TMAX = 2.4;

  const STAGES = [
    { label: '1. One feature, then two' },
    { label: '2. How they combine' },
    { label: '3. Counting them up' },
    { label: '4. The prediction, and the test' },
  ];
  // A fixed sample for stage 3, drawn once when that stage is entered. A
  // sample that kept growing under the sweep would make the count jump around
  // and break the only claim the stage makes.
  let counted = [];
  // Serial exhaustive adds the two times; parallel exhaustive takes the later
  // of them; coactive pools the evidence into one decision and beats both.
  const ARCH = [
    { key: 'serial', name: 'serial', sub: 'one, then the other',
      f: (a, b) => T0 + (a - T0) + (b - T0) },
    { key: 'parallel', name: 'parallel', sub: 'slower one decides',
      f: (a, b) => Math.max(a, b) },
    { key: 'coactive', name: 'coactive', sub: 'evidence pooled',
      f: (a, b) => T0 + 1 / (1 / Math.max(1e-6, a - T0) + 1 / Math.max(1e-6, b - T0)) },
  ];
  const COPY = [
    'Three blocks, in turn. First the face alone: a process runs until there is '
      + 'enough evidence to answer, taking a different length of time every '
      + 'trial. Then the word alone, which is the slower of the two. Then trials '
      + 'where both are needed. Each block\'s distribution is smoothed once it is '
      + 'done, so the three sit on one axis. Move the slider and watch the third '
      + 'one slide: it is always to the right of the other two. Whether it has '
      + 'slid <i>further</i> right than it had to is the actual question.',
    'That third distribution depends on how the two processes are organised, and '
      + 'that is '
      + 'a separate question from whether either is slowed down. Doing them one '
      + 'after the other adds the times together. Running them at once means '
      + 'waiting for the slower. Pooling the evidence into a single decision can '
      + 'beat either one alone. <b>These do not even push in the same '
      + 'direction</b> — two are slower than a single target and one is faster, '
      + 'with nothing interfering in any of them. So the next step compares the '
      + 'data against what one specific arrangement predicts, not against '
      + 'another condition.',
    'Before the two can be compared they have to be drawn the same way. Here '
      + 'are the face-alone trials from the first block, counted from the left: '
      + 'at every moment, how many of them have been answered. That running '
      + 'total is the curve, and the curve is all the next stage works on.',
    'So work out what to expect, and then test against it. If the two channels '
      + 'run independently, the chance you have finished both by some moment is '
      + 'just the chance you finished one times the chance you finished the '
      + 'other — the same multiplication as two coin flips. The sweep picks out '
      + 'one moment and does that multiplication. Done at every moment, it '
      + 'traces the dashed curve, which is the unlimited-capacity benchmark. '
      + 'The solid '
      + 'curve is what happened. The shaded gap between them is the whole '
      + 'measurement, and the capacity function underneath puts it on a scale '
      + 'where one means no cost. Move the slider to see the gap open and close. '
      + 'A real study runs this for each conjunction target separately.',
  ];

  let stage = 0;
  let trialCount = 0;
  let finished = false;
  let tA = [], tB = [], tAB = [];
  // The trial currently being drawn. It advances in real time so the bars
  // visibly fill rather than snapping to their final length each tick.
  let live = null;
  // Kept after the run ends so a still frame still shows a finished
  // process in each channel rather than three empty bars.
  let lastTrial = null;
  let shownLabel = null;
  let sweepAt = 0.62;
  let countedAt = { done: 0, at: 0 };
  let lastCounted = -1;
  const ANIM_MS = 300;   // wall time one visible trial takes to play out

  const draw1 = (rate) => T0 - Math.log(1 - Math.random()) / rate;

  /** Stage 3's fixed sample: one block of face-alone trials, in ms. */
  function makeCounted() {
    counted = Array.from({ length: 120 }, () => draw1(RATE_A) * 1000)
      .sort((a, b) => a - b);
  }

  function reset() {
    trialCount = 0; finished = false;
    tA = []; tB = []; tAB = []; live = null; lastTrial = null; shownLabel = null;
    lastCounted = -1;
  }

  /** One trial's three times: each channel alone, and both required. */
  function drawTrial() {
    const a = draw1(RATE_A), b = draw1(RATE_B);
    const ab = Math.max(T0 + (a - T0) / cap, T0 + (b - T0) / cap);
    return { a, b, ab };
  }

  /** 0 = face alone, 1 = word alone, 2 = both. Stage 1 runs them in turn. */
  function phaseOf(n) { return n < MAX_TRIALS / 3 ? 0 : n < (MAX_TRIALS * 2) / 3 ? 1 : 2; }

  function sample(display) {
    if (trialCount >= MAX_TRIALS) {
      if (!finished) { finished = true; live = null; render(); }
      return;
    }
    const ph = phaseOf(trialCount);
    trialCount += 1;
    const tr = drawTrial();
    // On stage 1 only one condition is running at a time; every other stage
    // needs all three conditions, so it collects them together.
    if (stage !== 0) { tA.push(tr.a); tB.push(tr.b); tAB.push(tr.ab); }
    else if (ph === 0) tA.push(tr.a);
    else if (ph === 1) tB.push(tr.b);
    else tAB.push(tr.ab);

    if (display) {
      // Stage 2 animates all three architectures from the same trial, so its
      // clock has to span the slowest of them, which is serial.
      const span = stage === 1
        ? (tr.a - T0) + (tr.b - T0)
        : stage !== 0 || ph === 2 ? Math.max(tr.a, tr.b) - T0
        : (ph === 0 ? tr.a : tr.b) - T0;
      live = { ...tr, phase: stage === 0 ? ph : 2, t0: performance.now(), span };
      lastTrial = live;
      shownLabel = ['face only', 'word only', 'both'][live.phase];
    }
    render();
  }

  // --- drawing helpers ------------------------------------------------------
  function histo(ctx, xs, x0, y0, wid, hgt, colour) {
    const BINS = 22;
    const counts = new Array(BINS).fill(0);
    xs.forEach((v) => {
      const k = Math.min(BINS - 1, Math.floor((v / TMAX) * BINS));
      if (k >= 0) counts[k] += 1;
    });
    const peak = Math.max(4, ...counts);
    counts.forEach((c, k) => {
      const bw = wid / BINS;
      const bh = (c / peak) * hgt;
      ctx.fillStyle = colour;
      ctx.globalAlpha = 0.65;
      ctx.fillRect(x0 + k * bw + 0.5, y0 + hgt - bh, bw - 1, bh);
      ctx.globalAlpha = 1;
    });
  }

  /** Kernel-density outline, used wherever a completed condition is drawn. */
  function smoothPile(ctx, xs, x0, y0, wid, hgt, colour, scaleTo) {
    if (!xs.length) return 1e-6;
    const bw = 0.075, N = 90, d = [];
    for (let i = 0; i < N; i++) {
      const g = (i / (N - 1)) * TMAX;
      d.push(xs.reduce((acc, v) => acc + Math.exp(-(((g - v) / bw) ** 2) / 2), 0)
        / (xs.length * bw));
    }
    const peak = scaleTo || Math.max(...d);
    ctx.beginPath();
    ctx.moveTo(x0, y0 + hgt);
    d.forEach((v, i) => ctx.lineTo(x0 + (i / (N - 1)) * wid,
                                   y0 + hgt - (v / peak) * hgt));
    ctx.lineTo(x0 + wid, y0 + hgt);
    ctx.closePath();
    ctx.fillStyle = colour; ctx.globalAlpha = 0.2; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.stroke();
    return peak;
  }

  function render() {
    // Stage 1 asks the reader to move this and watch the third distribution
    // slide, and the last stage is where it opens and closes the gap. The
    // architecture and counting stages ignore it entirely.
    el.querySelector('#cb-cap-row').hidden = stage === 1 || stage === 2;
    el.querySelector('#cb-panels').classList.toggle('is-wide', stage >= 2);
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const padL = 36, padR = 16, padB = 26;

    if (stage === 0) {
      midLabel.textContent = 'two processes, three distributions';
      // Both channels are always on display. Only one of them used to be, and
      // it was redrawn from scratch each sample, which read as flashing.
      const barH = 13, topY = 16;
      const prog = live
        ? Math.min(1, (performance.now() - live.t0) / ANIM_MS) * live.span
        : 0;
      void prog;
      const lane = (y, time, colour, label) => {
        const full = w - padL - padR;
        ctx.fillStyle = t.grid; ctx.globalAlpha = 0.28;
        ctx.fillRect(padL, y, full, barH);
        ctx.globalAlpha = 1;
        // Fills to where the process has got to, and stops at its own finish.
        const frac = Math.min(prog, time - T0) / (TMAX - T0);
        ctx.fillStyle = colour;
        ctx.fillRect(padL, y, Math.max(0, Math.min(1, frac)) * full, barH);
        if (live && prog >= time - T0) {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.arc(padL + ((time - T0) / (TMAX - T0)) * full, y + barH / 2, 4, 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = t.axis; ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(label, padL, y - 3);
      };
      const ph = live ? live.phase : phaseOf(trialCount);
      if (ph === 0 || ph === 2) lane(topY + 10, live ? live.a : T0, t.a, 'face channel');
      if (ph === 1 || ph === 2) {
        lane(topY + 10 + (ph === 2 ? barH + 20 : 0), live ? live.b : T0, t.b,
             'word channel');
      }

      // One axis, three outlines. Separate panels made them impossible to
      // compare; overlaid, the shift between them is the whole observation.
      const hy = topY + 10 + (barH + 20) * 2 + 10;
      const hh = h - hy - padB - 4;
      const full = w - padL - padR;
      ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, hy + hh); ctx.lineTo(padL + full, hy + hh); ctx.stroke();
      ctx.fillStyle = t.axis; ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('how long it took', padL + full / 2, h - 6);

      const conditions = [[tA, t.a, t.aFill, 'face alone'],
                     [tB, t.b, t.bFill, 'word alone'],
                     [tAB, t.accent, t.accent, 'both needed']];
      const BINS = 24;
      const binned = (xs) => {
        const c = new Array(BINS).fill(0);
        xs.forEach((v) => { const k = Math.floor((v / TMAX) * BINS);
                            if (k >= 0 && k < BINS) c[k] += 1; });
        return c;
      };
      // A Gaussian kernel over the samples. Once a block is done its jagged
      // histogram is replaced by this, because three overlapping bar outlines
      // are very hard to compare and three smooth curves are not.
      const kde = (xs, grid) => {
        const bw = 0.075;
        return grid.map((g) => xs.reduce((acc, v) =>
          acc + Math.exp(-(((g - v) / bw) ** 2) / 2), 0) / (xs.length * bw));
      };
      const GRID = Array.from({ length: 90 }, (_, i) => (i / 89) * TMAX);
      const done = [trialCount >= MAX_TRIALS / 3,
                    trialCount >= (MAX_TRIALS * 2) / 3,
                    finished];

      // One shared vertical scale, so the curves can be compared by height as
      // well as position.
      let peak = 1e-6;
      conditions.forEach(([xs], i) => {
        if (!xs.length) return;
        peak = Math.max(peak, done[i]
          ? Math.max(...kde(xs, GRID)) * (TMAX / BINS) * xs.length
          : Math.max(...binned(xs)));
      });

      conditions.forEach(([xs, stroke, fill, lab], i) => {
        if (!xs.length) return;
        ctx.beginPath();
        ctx.moveTo(padL, hy + hh);
        if (done[i]) {
          const d = kde(xs, GRID);
          GRID.forEach((g, k) => {
            const scaled = d[k] * (TMAX / BINS) * xs.length;
            ctx.lineTo(padL + (g / TMAX) * full, hy + hh - (scaled / peak) * hh);
          });
        } else {
          binned(xs).forEach((c, k) => {
            const x0 = padL + (k / BINS) * full, x1 = padL + ((k + 1) / BINS) * full;
            const y = hy + hh - (c / peak) * hh;
            ctx.lineTo(x0, y); ctx.lineTo(x1, y);
          });
        }
        ctx.lineTo(padL + full, hy + hh);
        ctx.closePath();
        ctx.fillStyle = fill; ctx.globalAlpha = done[i] ? 0.2 : 0.3; ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = stroke; ctx.lineWidth = done[i] ? 2.5 : 1.5;
        ctx.stroke();
        ctx.fillStyle = stroke; ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(lab, padL + full, hy + 10 + i * 12);
      });
    } else if (stage === 1) {
      midLabel.textContent = 'what each arrangement predicts';
      // Three architectures, each with a schematic and the double-target
      // distribution it produces from the same two channels.
      const gap = 10;
      const pw = (w - gap * 2) / 3;
      ARCH.forEach((arch, k) => {
        const px = k * (pw + gap);
        ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, 18.5, pw - 1, h - 42);
        ctx.fillStyle = t.ink; ctx.font = '600 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(arch.name, px + pw / 2, 12);

        // Schematic: the two channels as bars on a shared time axis, running
        // the way this architecture runs them. Static boxes said what the
        // arrangement was; bars show it happening.
        const el0 = live
          ? Math.min(1, (performance.now() - live.t0) / ANIM_MS) * live.span
          : (lastTrial ? lastTrial.span : 0);
        const ref = live || lastTrial;
        const a0 = (ref ? ref.a : T0) - T0;
        const b0 = (ref ? ref.b : T0) - T0;
        const totalSpan = Math.max(1e-6, a0 + b0);
        const bx0 = px + 10, bwid = pw - 20, bhh = 9, sy1 = 32, sy2 = 46;
        const seg = (x0, len, colour, done) => {
          ctx.fillStyle = t.grid; ctx.globalAlpha = 0.25;
          ctx.fillRect(bx0, x0.y, bwid, bhh); ctx.globalAlpha = 1;
          ctx.fillStyle = colour;
          ctx.fillRect(bx0 + (x0.start / totalSpan) * bwid, x0.y,
                       Math.max(0, len / totalSpan) * bwid, bhh);
          if (done) {
            ctx.beginPath();
            ctx.arc(bx0 + ((x0.start + len) / totalSpan) * bwid, x0.y + bhh / 2,
                    3, 0, TAU);
            ctx.fillStyle = colour; ctx.fill();
          }
        };
        if (arch.key === 'serial') {
          // One finishes, then the other starts.
          const aLen = Math.min(el0, a0);
          const bLen = Math.max(0, Math.min(el0 - a0, b0));
          seg({ y: sy1, start: 0 }, aLen, t.a, aLen >= a0);
          seg({ y: sy2, start: a0 }, bLen, t.b, bLen >= b0);
        } else if (arch.key === 'parallel') {
          // Both run from the start, at their own rates.
          seg({ y: sy1, start: 0 }, Math.min(el0, a0), t.a, el0 >= a0);
          seg({ y: sy2, start: 0 }, Math.min(el0, b0), t.b, el0 >= b0);
        } else {
          // Two channels feed one, which then runs to a single finish.
          const co = Math.max(1e-6, arch.f(ref ? ref.a : T0, ref ? ref.b : T0) - T0);
          const stub = Math.min(el0, co * 0.28);
          seg({ y: sy1, start: 0 }, stub, t.a, false);
          seg({ y: sy2, start: 0 }, stub, t.b, false);
          if (el0 > co * 0.28) {
            const merged = Math.min(el0, co) - co * 0.28;
            ctx.fillStyle = t.accent;
            ctx.fillRect(bx0 + ((co * 0.28) / totalSpan) * bwid, (sy1 + sy2) / 2,
                         Math.max(0, merged / totalSpan) * bwid, bhh);
            if (el0 >= co) {
              ctx.beginPath();
              ctx.arc(bx0 + (co / totalSpan) * bwid, (sy1 + sy2) / 2 + bhh / 2,
                      3, 0, TAU);
              ctx.fillStyle = t.accent; ctx.fill();
            }
          }
        }
        ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(arch.sub, px + pw / 2, 70);

        const pred = tA.map((a, i) => arch.f(a, tB[i] ?? a));
        const hy = 80, hh = h - hy - padB - 6;
        if (finished) smoothPile(ctx, pred, px + 8, hy, pw - 16, hh, t.accent);
        else histo(ctx, pred, px + 8, hy, pw - 16, hh, t.accent);
      });
    } else if (stage === 2) {
      midLabel.textContent = 'from trials to a running total';
      if (!counted.length) makeCounted();
      countedAt = drawRunningTotal(ctx, w, h, t, counted,
                                   (performance.now() % 5200) / 5200);
    } else {
      midLabel.textContent = 'the prediction, and the test';

      // A sweep running left to right. The multiplication is the thing this
      // stage teaches, so one moment is picked out, marked on the two inputs
      // and their product, and spelled out as arithmetic beside the figure.
      //
      // It covers the middle of the range rather than all of it. Past about
      // 1.4 s every curve has reached 1 and the sum reads "1.00 x 0.97 =
      // 0.97", which demonstrates nothing; the window where both numbers are
      // genuinely fractional is the only part worth pausing on.
      const sweep = 0.35 + ((performance.now() / 2800) % 1) * (1.4 - 0.35);
      sweepAt = sweep;

      // Room above the top panel for a title and a legend row, and a gap
      // between the panels for the lower one's title.
      const half = (h - padB - 42) / 2;
      const topY = 26, botY = topY + half + 30;
      const full = w - padL - padR;
      const x2t = (v) => padL + (v / TMAX) * full;

      // Idealised curves rather than the running sample. Live ECDFs were
      // jagged and kept moving, which buried the one relationship each stage
      // exists to show. Same family the samples are drawn from.
      const Fexp = (rate) => (v) => (v <= T0 ? 0 : 1 - Math.exp(-rate * (v - T0)));
      const FA = Fexp(RATE_A);
      const FB = Fexp(RATE_B);
      const FABpred = (v) => FA(v) * FB(v);
      // Capacity scales both channels' rates, so cap = 1 reproduces the
      // prediction exactly and C(t) sits on 1 at every moment.
      const FABobs = (v) => Fexp(RATE_A * cap)(v) * Fexp(RATE_B * cap)(v);

      const cumAxis = (y0) => {
        ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y0 + half); ctx.lineTo(padL + full, y0 + half);
        ctx.moveTo(padL, y0 + half); ctx.lineTo(padL, y0);
        ctx.stroke();
        // A proportion, 0 to 1, which is the scale the multiplication on
        // this stage works in: 0.72 x 0.42 only reads as a product if both
        // numbers are on the axis the reader is looking at.
        ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'right';
        ['1', '0.5', '0'].forEach((lab, k) => {
          ctx.fillText(lab, padL - 4, y0 + (k / 2) * half + (k === 0 ? 7 : k === 2 ? 3 : 4));
        });
        ctx.strokeStyle = t.grid; ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(padL, y0 + half / 2); ctx.lineTo(padL + full, y0 + half / 2);
        ctx.stroke(); ctx.globalAlpha = 1;
      };
      const cumCurve = (f, y0, colour, dash, width) => {
        ctx.beginPath();
        for (let v = 0; v <= TMAX; v += TMAX / 140) {
          const px = x2t(v), py = y0 + half - f(v) * half;
          if (v === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = colour; ctx.lineWidth = width ?? 2;
        if (dash) ctx.setLineDash(dash);
        ctx.stroke(); ctx.setLineDash([]);
      };

      // Top panel: the two single-target curves, their product, and what
      // happened. The gap between the last two IS the measurement, so it is
      // shaded rather than left to be inferred from two similar lines.
      ctx.fillStyle = t.axis; ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('proportion finished by now', padL, 10);
      // Four curves is two more than will fit as labels inside the panel, and
      // the free corners are nowhere near the curves they would name. A row
      // above the panel keeps each name next to its own line style.
      let lx = padL;
      [['face alone', t.a, null, 1.5], ['word alone', t.b, null, 1.5],
       ['both, if independent', t.accent, [4, 3], 2.5],
       ['what happened', t.ink, null, 2.5]].forEach(([name, colour, dash, lw]) => {
        ctx.strokeStyle = colour; ctx.lineWidth = lw;
        if (dash) ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(lx, topY - 8); ctx.lineTo(lx + 14, topY - 8);
        ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = colour; ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(name, lx + 18, topY - 5);
        lx += 18 + ctx.measureText(name).width + 14;
      });
      cumAxis(topY);
      ctx.beginPath();
      for (let v = 0; v <= TMAX; v += TMAX / 140) {
        ctx.lineTo(x2t(v), topY + half - FABpred(v) * half);
      }
      for (let v = TMAX; v >= 0; v -= TMAX / 140) {
        ctx.lineTo(x2t(v), topY + half - FABobs(v) * half);
      }
      ctx.closePath();
      ctx.fillStyle = t.warn; ctx.globalAlpha = 0.25; ctx.fill();
      ctx.globalAlpha = 1;
      // The two single-target curves are the inputs to the multiplication, so
      // they are thin; the product and the observation are the claim.
      cumCurve(FA, topY, t.a, null, 1.5);
      cumCurve(FB, topY, t.b, null, 1.5);
      cumCurve(FABpred, topY, t.accent, [5, 4], 2.5);
      cumCurve(FABobs, topY, t.ink, null, 2.5);

      // One moment, with both inputs and their product marked on it.
      ctx.strokeStyle = t.accent; ctx.setLineDash([2, 3]); ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x2t(sweep), topY); ctx.lineTo(x2t(sweep), topY + half);
      ctx.stroke(); ctx.setLineDash([]);
      [[FA(sweep), t.a], [FB(sweep), t.b], [FABpred(sweep), t.accent]]
        .forEach(([pv, c]) => {
          ctx.beginPath();
          ctx.arc(x2t(sweep), topY + half - pv * half, 4, 0, TAU);
          ctx.fillStyle = c; ctx.fill();
        });

      // Bottom panel: that gap on the capacity scale.
      ctx.fillStyle = t.axis; ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('that gap, as one number at each moment', padL, botY - 3);
      const c2y = (c) => botY + half - ((c - 0.4) / 1.2) * half;
      ctx.strokeStyle = t.accent; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padL, c2y(1)); ctx.lineTo(padL + full, c2y(1));
      ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = t.accent; ctx.font = '9px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('1 = exactly as predicted', padL + 6, c2y(1) - 5);

      ctx.beginPath();
      let began = false;
      for (let v = 0.35; v <= TMAX; v += TMAX / 160) {
        const fa = FA(v), fb = FB(v), fab = FABobs(v);
        if (fa < 0.02 || fb < 0.02 || fab < 0.02 || fab > 0.999) continue;
        const c = (Math.log(fa) + Math.log(fb)) / Math.log(fab);
        const py = c2y(Math.max(0.4, Math.min(1.6, c)));
        if (!began) { ctx.moveTo(x2t(v), py); began = true; }
        else ctx.lineTo(x2t(v), py);
      }
      ctx.strokeStyle = t.ink; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = t.axis; ctx.textAlign = 'center';
      ctx.font = '10px Inter, sans-serif';
      ctx.fillText('time', padL + full / 2, h - 3);
    }
    renderSide();
    renderStimulus();
  }

  function renderStimulus() {
    const both = true;
    stimEl.innerHTML = `
      <div class="tp-screen">
        <img src="${FACE_BASE}om1.jpg" alt="">
        <div class="tp-word is-${both ? 'bad' : 'good'}">${both ? 'Hate' : 'Cheer'}</div>
      </div>
      <div class="tp-truth">target: ${both ? 'old face + bad word' : 'old face'}</div>
      ${shownLabel ? `<div class="tp-answer is-ok">found<br><b>${shownLabel}</b></div>` : ''}`;
  }

  function renderSide() {
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    const ms = (v) => `${Math.round(v * 1000)} ms`;
    if (stage === 0) {
      side.innerHTML = `<div class="cm-title">average finish time</div>
        <div class="tally-row"><span>face alone</span><b>${ms(mean(tA))}</b></div>
        <div class="tally-row"><span>word alone</span><b>${ms(mean(tB))}</b></div>
        <div class="tally-row"><span>both needed</span><b>${ms(mean(tAB))}</b></div>
        <div class="side-note">${tA.length} trials. Both is slower at every
          setting of that slider, because you answer when the later of the two
          is done. How much slower is the question, and these three numbers
          cannot answer it.</div>`;
    } else if (stage === 1) {
      side.innerHTML = '<div class="cm-title">average, both needed</div>'
        + ARCH.map((arch) => {
          const pred = tA.map((a, i) => arch.f(a, tB[i] ?? a));
          return `<div class="tally-row"><span>${arch.name}</span>
            <b>${ms(mean(pred))}</b></div>`;
        }).join('')
        + `<div class="tally-row"><span>one alone</span>
            <b>${ms((mean(tA) + mean(tB)) / 2)}</b></div>
          <div class="side-note">The three do not agree on the sign: two are
            slower than a single target, one is faster, and none of them is
            interfering with anything. "Slower than one" says nothing on its
            own.</div>`;
    } else if (stage === 2) {
      // One write per trial the sweep passes rather than one per frame: the
      // count is the only thing here that changes, and at sixty a second the
      // text is unreadable anyway.
      if (countedAt.done === lastCounted) return;
      lastCounted = countedAt.done;
      side.innerHTML = `<div class="cm-title">at ${countedAt.at} ms</div>
        <div class="tally-row"><span>answered</span>
          <b>${countedAt.done} of ${countedAt.n}</b></div>
        <div class="tally-row"><span>proportion</span>
          <b>${countedAt.p.toFixed(2)}</b></div>
        <div class="side-note">${countedAt.done} of ${countedAt.n} is
          <b>${countedAt.p.toFixed(2)}</b>, and that is the height of the curve
          here. The curve is not a second measurement; it is this block,
          counted from the left and divided by the total. Every curve in the
          next stage is built exactly this way, which is what lets them be
          multiplied together.</div>`;
    } else {
      // Both halves of the stage get their own readout: the multiplication at
      // the swept moment, then the verdict the whole gap adds up to. The dots
      // tie each number to the curve it was read off.
      const Fx = (rate) => (v) => (v <= T0 ? 0 : 1 - Math.exp(-rate * (v - T0)));
      const at = sweepAt;
      const a = Fx(RATE_A)(at), b = Fx(RATE_B)(at);
      const dot = (colour) =>
        `<i class="tally-dot" style="background:${colour}"></i>`;

      // C_AND(t) = [log F_A + log F_B] / log F_AB, which is 1 exactly when the
      // observed curve matches the product.
      const vs = [];
      for (let v = 0.45; v <= 1.6; v += 0.05) {
        const fa = Fx(RATE_A)(v), fb = Fx(RATE_B)(v);
        const fab = Fx(RATE_A * cap)(v) * Fx(RATE_B * cap)(v);
        if (fa > 0.02 && fb > 0.02 && fab > 0.02 && fab < 0.999) {
          vs.push((Math.log(fa) + Math.log(fb)) / Math.log(fab));
        }
      }
      const c = vs.length ? vs.reduce((p, q) => p + q, 0) / vs.length : NaN;
      const verdict = c < 0.95 ? ['limited capacity',
          'The observed curve lags the prediction. Handling both cost something '
          + 'beyond the arithmetic of waiting for the later of two things.']
        : c > 1.05 ? ['super capacity',
          'The observed curve runs ahead of the prediction. Still slower than '
          + 'either target alone, but less slow than independence requires, so '
          + 'the channels sped up under load.']
        : ['unlimited capacity',
          'The two curves sit on top of each other. Both targets were handled '
          + 'as if each were alone. This is the benchmark, not a null result.'];
      side.innerHTML = `<div class="cm-title">at ${ms(at)}</div>
        <div class="tally-row"><span>${dot(t.a)}face done</span>
          <b>${a.toFixed(2)}</b></div>
        <div class="tally-row"><span>${dot(t.b)}word done</span>
          <b>${b.toFixed(2)}</b></div>
        <div class="tally-row"><span>${dot(t.accent)}both, if independent</span>
          <b>${(a * b).toFixed(2)}</b></div>
        <div class="side-note">${a.toFixed(2)} × ${b.toFixed(2)} =
          ${(a * b).toFixed(2)}. Two coin flips both landing heads is
          0.5 × 0.5 = 0.25; this is the same sum, done at every moment.</div>
        <div class="cm-title is-second">${verdict[0]}</div>
        <div class="tally-row"><span>C(t), averaged</span>
          <b>${isFinite(c) ? c.toFixed(2) : '—'}</b></div>
        <div class="side-note">${verdict[1]} A full study repeats this for all
          four conjunction targets — old+good, old+bad, young+good,
          young+bad. This session only collects one of them.</div>`;
    }
  }

  const replay = document.createElement('button');
  replay.className = 'stage-btn is-replay';
  replay.type = 'button';
  replay.textContent = '↻ again';
  replay.addEventListener('click', () => {
    reset();
    if (stage === 2) makeCounted();
    render();
  });

  STAGES.forEach((st, i) => {
    const b = document.createElement('button');
    b.className = 'stage-btn'; b.type = 'button'; b.textContent = st.label;
    b.setAttribute('aria-selected', String(i === 0));
    b.addEventListener('click', () => {
      stage = i; reset();
      if (i === 2) makeCounted();
      for (const o of nav.children) o.setAttribute('aria-selected', String(o === b));
      readout.innerHTML = COPY[i];
      render();
    });
    nav.appendChild(b);
  });
  nav.appendChild(replay);

  const capIn = el.querySelector('#cb-cap');
  const capOut = el.querySelector('#cb-cap-out');
  const capLabel = () => (cap < 0.97 ? 'limited — it cost you'
    : cap > 1.03 ? 'super — less than it should have'
    : 'unlimited — exactly as predicted');
  capIn.addEventListener('input', () => {
    cap = +capIn.value / 100;
    capOut.textContent = capLabel();
    // Stages 3 and 4 are drawn from closed form, so there is nothing to
    // resample; the earlier stages collect data and do need a fresh run.
    if (stage <= 1) reset();
    render();
  });
  capOut.textContent = capLabel();

  readout.innerHTML = COPY[0];
  render();
  let tick = 0;
  const timer = setInterval(() => {
    tick += 1;
    if (trialCount < SLOW_TRIALS) {
      // One visible trial at a time, with room for the bars to fill.
      if (tick % 7 === 0) sample(true);
    } else {
      sample(tick % 10 === 0);
      sample(false);
    }
  }, 70);
  // Separate frame loop: the bars advance in real time between samples, which
  // is what makes them read as a process rather than a result.
  let raf = 0;
  const frame = () => {
    if ((live && stage <= 1) || stage >= 2) render();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  window.addEventListener('resize', render);
  return () => { clearInterval(timer); cancelAnimationFrame(raf); };
}

/**
 * The two-panel "a set of response times, counted up" picture.
 *
 * Both of the response-time methods compare cumulative curves -- capacity
 * against the product of two others, filtering by the largest gap between two
 * -- and neither is readable by someone who has not been told what the curve
 * is. The answer is not a definition but a picture: the curve is the sample
 * underneath it, counted from the left.
 *
 * So the sweep is the whole thing. Everything it has passed is filled in below
 * and counted above, and the curve's height at the sweep is that count. Both
 * tabs call this, so the two cannot drift into describing it differently.
 *
 * Drawing only: the caller owns the canvas, the sample and the clock. Returns
 * the count at the sweep so the caller can write its own readout.
 *
 * @param {number[]} sorted  response times in ms, ascending
 * @param {number} phase     sweep position through the range, 0 to 1
 */
export function drawRunningTotal(ctx, w, h, t, sorted, phase) {
  const n = sorted.length;
  const padL = 54, padR = 20, padB = 30;
  const full = w - padL - padR;
  const LO = Math.floor((sorted[0] - 60) / 50) * 50;
  // The axis stops at the 97th percentile rather than the slowest trial. One
  // lapse can be three times the median, and letting it set the range hands a
  // third of the picture to empty space the sweep crosses counting nothing.
  // The few beyond it are drawn at the right edge and still counted there --
  // ordinary axis clipping, not dropped data.
  const HI = Math.ceil((sorted[Math.floor((n - 1) * 0.97)] + 50) / 50) * 50;
  const clip = (v) => Math.min(v, HI);
  const x2 = (v) => padL + ((clip(v) - LO) / (HI - LO)) * full;

  const gap = 24;
  const half = (h - padB - 18 - gap) / 2;
  const topY = 18, botY = topY + half + gap;
  const sweep = LO + phase * (HI - LO);
  const done = sorted.filter((v) => clip(v) <= sweep).length;

  // --- the running total ----------------------------------------------------
  ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, topY); ctx.lineTo(padL, topY + half);
  ctx.lineTo(padL + full, topY + half); ctx.stroke();
  // A proportion rather than a count, because that is the scale both methods
  // below compare curves on, and the count is in the readout beside it.
  ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
  ctx.textAlign = 'right';
  ['1', '0.5', '0'].forEach((lab, k) => {
    ctx.fillText(lab, padL - 6, topY + (k / 2) * half + (k === 0 ? 7 : k === 2 ? 3 : 4));
  });
  ctx.strokeStyle = t.grid; ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(padL, topY + half / 2); ctx.lineTo(padL + full, topY + half / 2);
  ctx.stroke(); ctx.globalAlpha = 1;
  ctx.font = '10px Inter, sans-serif'; ctx.textAlign = 'left';
  ctx.fillStyle = t.axis;
  ctx.fillText('proportion finished by now', padL, topY - 6);

  // Drawn only as far as the sweep, so it is visibly being traced out by the
  // counting rather than sitting there already finished.
  ctx.beginPath();
  ctx.moveTo(padL, topY + half);
  let k = 0;
  while (k < done) {
    const x = x2(sorted[k]);
    ctx.lineTo(x, topY + half - (k / n) * half);
    k += 1;
    ctx.lineTo(x, topY + half - (k / n) * half);
  }
  ctx.lineTo(x2(sweep), topY + half - (done / n) * half);
  ctx.strokeStyle = t.accent; ctx.lineWidth = 2.5; ctx.stroke();

  // --- the sample it counts -------------------------------------------------
  const BINS = 32;
  const counts = new Array(BINS).fill(0);
  sorted.forEach((v) => {
    const b = Math.min(BINS - 1, Math.floor(((clip(v) - LO) / (HI - LO)) * BINS));
    if (b >= 0) counts[b] += 1;
  });
  const peak = Math.max(...counts);
  ctx.fillStyle = t.axis; ctx.font = '10px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('the response times it is counting', padL, botY - 6);
  counts.forEach((c, b) => {
    const bw = full / BINS;
    // Bars the sweep has passed are filled, the rest outlined. The filled area
    // and the curve's height above are the same quantity.
    const passed = LO + ((b + 1) / BINS) * (HI - LO) <= sweep;
    ctx.fillStyle = passed ? t.accent : t.grid;
    ctx.globalAlpha = passed ? 0.5 : 0.35;
    ctx.fillRect(padL + b * bw + 0.5, botY + half - (c / peak) * half,
                 bw - 1, (c / peak) * half);
    ctx.globalAlpha = 1;
  });
  ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, botY + half); ctx.lineTo(padL + full, botY + half); ctx.stroke();
  ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
  ctx.textAlign = 'center';
  for (let v = Math.ceil(LO / 200) * 200; v < HI - 40; v += 200) {
    ctx.beginPath();
    ctx.moveTo(x2(v), botY + half); ctx.lineTo(x2(v), botY + half + 4);
    ctx.stroke();
    ctx.fillText(`${v}`, x2(v), botY + half + 15);
  }
  ctx.font = '10px Inter, sans-serif';
  ctx.fillText('response time (ms)', padL + full / 2, h - 2);

  // --- the sweep, tying the two together ------------------------------------
  ctx.strokeStyle = t.b; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x2(sweep), topY); ctx.lineTo(x2(sweep), botY + half);
  ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(x2(sweep), topY + half - (done / n) * half, 5, 0, TAU);
  ctx.fillStyle = t.b; ctx.fill();

  return { done, n, p: done / n, at: Math.round(sweep / 10) * 10 };
}

/**
 * Filtering: two conditions from trials you already ran.
 *
 * The target never changes. Only the feature the participant was told to
 * ignore does. If the two response-time distributions drift apart, the irrelevant
 * feature got in. No extra block is needed to ask this -- it is a second
 * reading of the single-target detection trials.
 *
 * Two stages, because there are two separate things to see. The first is that
 * the two can separate at all. The second is the reason the test is mRTi, on
 * whole distributions, rather than a comparison of two averages: a leak can
 * reshape a distribution without moving its centre, and then the means agree
 * while the distributions plainly do not.
 */
export function filteringBuildUp(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <div class="stage-nav" role="tablist" aria-label="Build-up"></div>
    <div class="figure-controls" id="fb-shift-row">
      <label>Leakage from the irrelevant word
        <input type="range" id="fb-shift" min="0" max="180" value="0" step="5">
        <output id="fb-shift-out"></output>
      </label>
    </div>
    <div class="figure-controls" id="fb-shape-row" hidden>
      <label>How much the word reshapes the trials
        <input type="range" id="fb-shape" min="0" max="90" value="0" step="5">
        <output id="fb-shape-out"></output>
      </label>
    </div>
    <div class="three-panel">
      <div class="tp-col">
        <div class="tp-label">on screen</div>
        <div class="tp-stimulus" id="fb-stim"></div>
      </div>
      <div class="tp-col">
        <div class="tp-label" id="fb-mid-label">two conditions, one question</div>
        <canvas class="figure-canvas" height="250"></canvas>
      </div>
      <div class="tp-col">
        <div class="tp-label">the data</div>
        <div class="anim-side" id="fb-side"></div>
      </div>
    </div>
    <p class="figure-readout" id="fb-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const side = el.querySelector('#fb-side');
  const stimEl = el.querySelector('#fb-stim');
  const midLabel = el.querySelector('#fb-mid-label');
  const readout = el.querySelector('#fb-readout');
  const nav = el.querySelector('.stage-nav');
  const shiftIn = el.querySelector('#fb-shift');
  const shapeIn = el.querySelector('#fb-shape');
  const t = theme(el);

  // Enough trials per condition for a distribution to have a shape, and close
  // to what one of these blocks actually yields. The animation stops here
  // rather than rolling a window forever: a figure that never settles cannot
  // be read, and once both distributions have their shape there is nothing
  // further to show.
  const MAX_TRIALS = 120;
  const BASE = 520;         // ms before the decision can finish at all
  const TAIL = 120;         // mean of the exponential tail on top of it
  const LO = 450, HI = 1150;
  // Two sets of n draws from this distribution put the standard error of
  // their difference at TAIL * sqrt(2/n). Below this many trials the gap
  // between the means is mostly sampling noise and the figure says so rather
  // than reporting it; above it, a difference this size is worth a word.
  const ENOUGH = 40;
  const NOISE = 30;         // ms; a gap under this is not worth calling a gap

  const STAGES = [
    { label: '1. Two conditions' },
    { label: '2. Counting them up' },
    { label: '3. The case two averages cannot see' },
  ];
  // A fixed sample for stage 2, drawn once on entry, so the count under the
  // sweep does not jump around while the reader is following it.
  let counted = [];
  let countedAt = { done: 0, at: 0 };
  let lastCounted = -1;
  const COPY = [
    'These are trials that have already been run. The question never changes — '
      + 'is there an old face? — and neither does the target. The only thing '
      + 'that differs between the two conditions is the word beside the face, '
      + 'which '
      + 'the instruction said to ignore. Slide the leakage up and watch them come '
      + 'apart. Nothing else could have moved them, so if they separate, the '
      + 'irrelevant feature got in.',
    'Both conditions have to be drawn the same way before they can be '
      + 'compared, by the same running total the capacity panel builds. '
      + 'Here is one of them, counted from the left: at every '
      + 'moment, how many of those trials have been answered. That running '
      + 'total is the curve, and the next stage compares two of them.',
    'Here the ignored word does not make '
      + 'the response slower on average — it changes the <i>shape</i> of the '
      + 'distribution, pushing the start later and pulling the tail in. The two '
      + 'averages stay on top of each other while the two distributions pull '
      + 'apart, and a test on the means reports nothing. This is why the '
      + 'measure compares the whole distributions and takes the largest gap '
      + 'between them.',
  ];

  let stage = 0;
  let rtPleasant = [], rtUnpleasant = [];
  // Which condition the trial on screen belongs to. The two alternate, so the
  // stimulus panel shows the comparison being built one trial at a time.
  let current = 0;

  const expo = (mean) => -mean * Math.log(1 - Math.random());

  /** One trial into each condition, under whichever stage's manipulation. */
  function sampleOnce() {
    if (stage !== 2) {
      const shift = +shiftIn.value;
      rtPleasant.push(BASE + expo(TAIL));
      rtUnpleasant.push(BASE + shift + expo(TAIL));
    } else {
      // Later to get going, quicker once going. Moving the floor up by d and
      // the tail's mean down by d leaves the mean exactly where it was, so
      // every difference between the two conditions is in the shape.
      const d = +shapeIn.value;
      rtPleasant.push(BASE + expo(TAIL));
      rtUnpleasant.push(BASE + d + expo(TAIL - d));
    }
    current = 1 - current;
  }

  function reset() {
    rtPleasant = []; rtUnpleasant = []; current = 0; lastCounted = -1;
  }

  /** Stage 2's fixed sample: one condition's worth of trials, in ms. */
  function makeCounted() {
    counted = Array.from({ length: MAX_TRIALS }, () => BASE + expo(TAIL))
      .sort((a, b) => a - b);
  }

  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const ms = (v) => `${Math.round(v)} ms`;

  /**
   * Largest vertical gap between the two empirical distributions, and where it
   * falls. This is the Kolmogorov-Smirnov statistic the real analysis tests.
   */
  function ksGap() {
    if (rtPleasant.length < 4) return { d: 0, at: (LO + HI) / 2 };
    const all = [...rtPleasant, ...rtUnpleasant].sort((p, q) => p - q);
    let best = 0, at = all[0];
    const cdf = (xs, x) => xs.reduce((n, v) => n + (v <= x ? 1 : 0), 0) / xs.length;
    all.forEach((x) => {
      const gap = Math.abs(cdf(rtPleasant, x) - cdf(rtUnpleasant, x));
      if (gap > best) { best = gap; at = x; }
    });
    return { d: best, at };
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const padL = 40, padR = 16, padB = 28;
    const full = w - padL - padR;
    const x2 = (v) => padL + ((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * full;

    // A shared time axis with real numbers on it: both stages are claims about
    // milliseconds, and a bare axis makes them unreadable.
    const axis = (y) => {
      ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + full, y); ctx.stroke();
      ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
      ctx.textAlign = 'center';
      [600, 800, 1000].forEach((v) => {
        ctx.beginPath();
        ctx.moveTo(x2(v), y); ctx.lineTo(x2(v), y + 4); ctx.stroke();
        ctx.fillText(`${v}`, x2(v), y + 14);
      });
      ctx.font = '10px Inter, sans-serif';
      ctx.fillText('response time (ms)', padL + full / 2, h - 3);
    };

    if (stage === 0) {
      midLabel.textContent = 'two conditions, one question';
      const rowY = [h * 0.33, h * 0.68];
      const names = ['word was pleasant', 'word was unpleasant'];
      const conditions = [rtPleasant, rtUnpleasant];
      const colours = [t.a, t.b];

      rowY.forEach((y, i) => {
        ctx.fillStyle = colours[i]; ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(names[i], padL, y - 26);
        conditions[i].forEach((v, k) => {
          ctx.beginPath();
          // A fixed stagger rather than a random one, so a dot does not jump
          // when the sample is redrawn.
          ctx.arc(x2(v), y + ((k * 7) % 25) - 12, 3, 0, TAU);
          ctx.fillStyle = colours[i]; ctx.globalAlpha = 0.45; ctx.fill();
          ctx.globalAlpha = 1;
        });
        if (conditions[i].length) {
          ctx.strokeStyle = colours[i]; ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(x2(mean(conditions[i])), y - 20);
          ctx.lineTo(x2(mean(conditions[i])), y + 20);
          ctx.stroke();
        }
      });

      // The two means, joined. The gap between them is the whole of stage one,
      // so it is drawn and labelled rather than left to the eye.
      if (rtPleasant.length >= ENOUGH) {
        const mA = x2(mean(rtPleasant)), mB = x2(mean(rtUnpleasant));
        ctx.strokeStyle = t.accent; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(mA, rowY[0] + 20); ctx.lineTo(mA, rowY[1] - 20);
        ctx.moveTo(mB, rowY[0] + 20); ctx.lineTo(mB, rowY[1] - 20);
        ctx.stroke(); ctx.setLineDash([]);
        const midY = (rowY[0] + rowY[1]) / 2;
        ctx.strokeStyle = t.accent; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(mA, midY); ctx.lineTo(mB, midY); ctx.stroke();
        const d = mean(rtUnpleasant) - mean(rtPleasant);
        ctx.fillStyle = t.accent; ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(Math.abs(d) < NOISE ? 'means together' : `${Math.round(d)} ms apart`,
                     (mA + mB) / 2, midY - 11);
      }
      axis(h - padB);
    } else if (stage === 1) {
      midLabel.textContent = 'from trials to a running total';
      if (!counted.length) makeCounted();
      countedAt = drawRunningTotal(ctx, w, h, t, counted,
                                   (performance.now() % 5200) / 5200);
    } else {
      midLabel.textContent = 'the whole distribution, not its centre';
      const top = 16, plotH = h - padB - top - 6;

      ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, top); ctx.lineTo(padL, top + plotH); ctx.stroke();
      ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
      ctx.textAlign = 'right';
      ['1', '0.5', '0'].forEach((lab, k) => {
        ctx.fillText(lab, padL - 4,
                     top + (k / 2) * plotH + (k === 0 ? 7 : k === 2 ? 3 : 4));
      });
      ctx.textAlign = 'left'; ctx.font = '10px Inter, sans-serif';
      ctx.fillText('proportion finished', padL + 8, top - 4);
      ctx.font = '9px Inter, sans-serif';

      const curve = (xs, colour) => {
        if (!xs.length) return;
        const sorted = [...xs].sort((p, q) => p - q);
        ctx.beginPath();
        ctx.moveTo(padL, top + plotH);
        sorted.forEach((v, k) => {
          const y = top + plotH - ((k + 1) / sorted.length) * plotH;
          ctx.lineTo(x2(v), top + plotH - (k / sorted.length) * plotH);
          ctx.lineTo(x2(v), y);
        });
        ctx.lineTo(padL + full, top);
        ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.stroke();
      };
      curve(rtPleasant, t.a);
      curve(rtUnpleasant, t.b);

      // The statistic, drawn where it is taken: the tallest vertical gap
      // between the two curves.
      const { d, at } = ksGap();
      if (d > 0) {
        const cdf = (xs, x) => xs.reduce((n, v) => n + (v <= x ? 1 : 0), 0)
          / Math.max(1, xs.length);
        const yA = top + plotH - cdf(rtPleasant, at) * plotH;
        const yB = top + plotH - cdf(rtUnpleasant, at) * plotH;
        ctx.strokeStyle = t.warn; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x2(at), yA); ctx.lineTo(x2(at), yB); ctx.stroke();
        ctx.fillStyle = t.warn; ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`largest gap ${d.toFixed(2)}`,
                     x2(at) + 6, (yA + yB) / 2 + 3);
      }

      // Both means on the axis. They sit on top of each other however far the
      // slider goes, which is the point of the stage.
      if (rtPleasant.length > 6) {
        [[mean(rtPleasant), t.a], [mean(rtUnpleasant), t.b]].forEach(([m, colour]) => {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.moveTo(x2(m), top + plotH);
          ctx.lineTo(x2(m) - 5, top + plotH + 8);
          ctx.lineTo(x2(m) + 5, top + plotH + 8);
          ctx.closePath(); ctx.fill();
        });
        ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('both averages', x2(mean(rtPleasant)), top + plotH + 19);
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = t.a; ctx.font = '9px Inter, sans-serif';
      ctx.fillText('pleasant word', padL + 8, top + 10);
      ctx.fillStyle = t.b;
      ctx.fillText('unpleasant word', padL + 8, top + 22);

      ctx.fillStyle = t.axis; ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('response time (ms)', padL + full / 2, h - 3);
    }
    renderSide();
  }

  function renderStimulus() {
    const bad = current === 1;
    stimEl.innerHTML = `
      <div class="tp-screen">
        <img src="${FACE_BASE}om1.jpg" alt="">
        <div class="tp-word is-${bad ? 'bad' : 'good'}">${bad ? 'Hate' : 'Cheer'}</div>
      </div>
      <div class="tp-truth">target: old face. The word is not the question.</div>
      <div class="tp-answer is-ok">this one goes in the<br>
        <b>${bad ? 'unpleasant' : 'pleasant'} condition</b></div>`;
  }

  function renderSide() {
    if (stage === 1) {
      // One write per trial the sweep passes, not one per frame.
      if (countedAt.done === lastCounted) return;
      lastCounted = countedAt.done;
      side.innerHTML = `<div class="cm-title">at ${countedAt.at} ms</div>
        <div class="tally-row"><span>answered</span>
          <b>${countedAt.done} of ${countedAt.n}</b></div>
        <div class="tally-row"><span>proportion</span>
          <b>${countedAt.p.toFixed(2)}</b></div>
        <div class="side-note">${countedAt.done} of ${countedAt.n} is
          <b>${countedAt.p.toFixed(2)}</b>, and that is the height of the curve
          here. The curve is not a second measurement; it is this condition,
          counted from the left and divided by the total. The next stage puts
          two of them side by side and measures the gap.</div>`;
      return;
    }
    const n = rtPleasant.length;
    if (n < 10) {
      side.innerHTML = `<div class="cm-title">collecting</div>
        <div class="side-note">${n} trials in each condition so far.</div>`;
      return;
    }
    // Until there are enough trials the gap between two means is mostly noise,
    // and a figure that reports it as a finding teaches the wrong lesson.
    const thin = n < ENOUGH
      ? ` Only ${n} trials per condition so far — at this count the gap between two
          averages is mostly sampling noise. It settles by about ${ENOUGH}.`
      : '';
    const d = mean(rtUnpleasant) - mean(rtPleasant);
    if (stage === 0) {
      side.innerHTML = `<div class="cm-title">average response time</div>
        <div class="tally-row"><span>pleasant word</span>
          <b>${ms(mean(rtPleasant))}</b></div>
        <div class="tally-row"><span>unpleasant word</span>
          <b>${ms(mean(rtUnpleasant))}</b></div>
        <div class="tally-row"><span>difference</span>
          <b>${ms(d)}</b></div>
        <div class="side-note">${n} trials per condition.${thin || ` ${
          Math.abs(d) < NOISE
            ? 'The two distributions sit on top of each other. The word that was '
              + 'supposed to be irrelevant was, in fact, irrelevant.'
            : 'The target was identical in both. The only thing that could '
              + 'have moved these apart is the feature the instruction said '
              + 'to ignore.'}`}</div>`;
      return;
    }
    const { d: ks } = ksGap();
    side.innerHTML = `<div class="cm-title">what each test sees</div>
      <div class="tally-row"><span>difference in averages</span>
        <b>${ms(d)}</b></div>
      <div class="tally-row"><span>largest gap, D</span>
        <b>${ks.toFixed(2)}</b></div>
      <div class="side-note">${n} trials per condition.${thin || ` ${
        +shapeIn.value === 0
          ? 'With the slider at nothing the two conditions really are the same, and '
            + 'both tests agree about that.'
          : 'The averages agree to within a few milliseconds, and a test on '
            + 'them reports nothing. The distributions are a different story, '
            + 'and D is what the analysis actually tests.'}`}
        A real study runs this separately for each single-target block.</div>`;
  }

  STAGES.forEach((st, i) => {
    const b = document.createElement('button');
    b.className = 'stage-btn'; b.type = 'button'; b.textContent = st.label;
    b.setAttribute('aria-selected', String(i === 0));
    b.addEventListener('click', () => {
      stage = i; reset();
      if (i === 1) makeCounted();
      el.querySelector('#fb-shift-row').hidden = i !== 0;
      el.querySelector('#fb-shape-row').hidden = i !== 2;
      for (const o of nav.children) o.setAttribute('aria-selected', String(o === b));
      readout.innerHTML = COPY[i];
      renderStimulus();
      render();
    });
    nav.appendChild(b);
  });

  const replay = document.createElement('button');
  replay.className = 'stage-btn is-replay';
  replay.type = 'button';
  replay.textContent = '↻ again';
  replay.addEventListener('click', () => {
    reset();
    if (stage === 1) makeCounted();
    renderStimulus();
    render();
  });
  nav.appendChild(replay);

  shiftIn.addEventListener('input', () => {
    el.querySelector('#fb-shift-out').textContent =
      +shiftIn.value === 0 ? 'none' : `${shiftIn.value} ms`;
    reset(); render();
  });
  shapeIn.addEventListener('input', () => {
    el.querySelector('#fb-shape-out').textContent =
      +shapeIn.value === 0 ? 'none' : `${shapeIn.value} ms later, ${shapeIn.value} ms shorter`;
    reset(); render();
  });
  el.querySelector('#fb-shift-out').textContent = 'none';
  el.querySelector('#fb-shape-out').textContent = 'none';

  readout.innerHTML = COPY[0];
  renderStimulus();
  render();
  // The two sampling stages have nothing to animate between trials, so the
  // interval is their whole clock. The counting stage sweeps continuously and
  // needs frames, which it gets only while it is the stage on screen.
  let raf = 0;
  const frame = () => {
    if (stage === 1) render();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const timer = setInterval(() => {
    if (rtPleasant.length >= MAX_TRIALS) return;   // capped; nothing to redraw
    sampleOnce();
    renderStimulus();
    render();
  }, 180);
  window.addEventListener('resize', render);
  return () => { clearInterval(timer); cancelAnimationFrame(raf); };
}

// ---------------------------------------------------------------- designs

/**
 * What a trial in one of these tasks actually looks like.
 *
 * The three model-based measures do not reuse the IAT's sorting trial, and a
 * reader who has only seen that trial will assume they do. Each card shows the
 * instruction, the display, and the response options for one design, side by
 * side with the task it is not.
 *
 * @param {object} spec
 *   title     what the design is called on the page
 *   asks      the instruction the participant is working under
 *   displays  one or more {face, word, caption} shown as the screen
 *   keys      [{key, text}] response options
 *   note      what distinguishes this design from the IAT trial
 */
export function designCard(host, spec) {
  const el = document.createElement('div');
  el.className = 'design-card';
  const display = (d) => `
    <div class="dc-screen">
      ${d.asks ? `<div class="dc-screen-asks">${d.asks}</div>` : ''}
      <div class="dc-stim">
        ${d.face ? `<img src="${FACE_BASE}${d.face}.jpg" alt="">` : ''}
        ${d.word ? `<div class="dc-word">${d.word}</div>` : ''}
      </div>
      ${d.caption ? `<div class="dc-caption">${d.caption}</div>` : ''}
    </div>`;

  el.innerHTML = `
    <div class="dc-head">
      <span class="dc-title">${spec.title}</span>
      <span class="dc-asks">${spec.asks}</span>
    </div>
    <div class="dc-screens">${spec.displays.map(display).join('')}</div>
    <div class="dc-keys">
      ${spec.keys.map((k) => `<span class="dc-key"><kbd>${k.key}</kbd> ${k.text}</span>`).join('')}
    </div>
    <p class="dc-note">${spec.note}</p>`;
  host.appendChild(el);
}

export const DESIGNS = {
  identification: {
    title: 'Identification',
    asks: 'Which pair was that?',
    displays: [{ face: 'om1', word: 'Grief', caption: 'shown for 400 ms, then gone' }],
    keys: [
      { key: 'E', text: 'young + bad' }, { key: 'I', text: 'old + bad' },
      { key: 'F', text: 'young + good' }, { key: 'J', text: 'old + good' },
    ],
    note: 'Four answers, not two, and the display is too brief to be certain. '
      + 'The mistakes are the data: which pair you reach for when you get it '
      + 'wrong is what says whether the two features are registered separately.',
  },
  detection: {
    title: 'Detection',
    asks: 'Three blocks, three questions, one display',
    // The same screen three times. What changes between blocks is the question,
    // not the stimulus, and those three questions are exactly the three
    // conditions the capacity analysis below compares.
    displays: [
      { face: 'om1', word: 'Hate', asks: 'Is the face <b>old</b>?',
        caption: 'single target — the face' },
      { face: 'om1', word: 'Hate', asks: 'Is the word <b>bad</b>?',
        caption: 'single target — the word' },
      { face: 'om1', word: 'Hate', asks: 'Is the face <b>old</b> and the word <b>bad</b>?',
        caption: 'both targets' },
    ],
    keys: [{ key: 'I', text: 'yes' }, { key: 'E', text: 'no' }],
    note: 'The display never changes; the question does. How fast you answer '
      + 'the first two sets the benchmark, and how fast you answer the third is '
      + 'what gets measured against it.',
  },
  filtering: {
    title: 'Filtering',
    asks: 'Is an <b>old face</b> there?',
    displays: [
      { face: 'om1', word: 'Hate', caption: 'target present, word unpleasant' },
      { face: 'om1', word: 'Cheer', caption: 'same target, word pleasant' },
    ],
    keys: [{ key: 'I', text: 'yes' }, { key: 'E', text: 'no' }],
    note: 'These are the single-target detection trials, read a second way — '
      + 'no extra block is needed. The word is irrelevant to the question, so '
      + 'if your speed changes with it, you were not able to ignore it.',
  },
};

// ---------------------------------------------------------------- GRT

/**
 * The perceptual space a General Recognition Theory model describes.
 *
 * Four stimuli, two dimensions, one bivariate distribution per stimulus. The
 * correlation control is perceptual dependence within a stimulus; the shift
 * control moves one row along the other dimension, which is a failure of
 * perceptual separability. The confusion matrix beside it is what a
 * participant's data would look like, and is what GRIN actually sees.
 */
export function grtFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <div class="figure-split">
      <div class="grt-space">
        <canvas class="figure-canvas" height="280"></canvas>
        <div class="quad-chip" data-q="tl">
          <img src="${FACE_BASE}yf2.jpg" alt=""><span class="chip-word is-bad">Bad</span>
        </div>
        <div class="quad-chip" data-q="tr">
          <img src="${FACE_BASE}om1.jpg" alt=""><span class="chip-word is-bad">Bad</span>
        </div>
        <div class="quad-chip" data-q="bl">
          <img src="${FACE_BASE}yf2.jpg" alt=""><span class="chip-word is-good">Good</span>
        </div>
        <div class="quad-chip" data-q="br">
          <img src="${FACE_BASE}om1.jpg" alt=""><span class="chip-word is-good">Good</span>
        </div>
      </div>
      <div class="confusion" id="grt-confusion"></div>
    </div>
    <div class="figure-controls">
      <label>Perceptual correlation
        <input type="range" id="g-rho" min="-80" max="80" value="0" step="5">
        <output id="g-rho-out"></output>
      </label>
      <label>Age percept shifts with the word
        <input type="range" id="g-ps-age" min="-120" max="120" value="0" step="5">
        <output id="g-ps-age-out"></output>
      </label>
      <label>Valence percept shifts with the face
        <input type="range" id="g-ps-val" min="-120" max="120" value="0" step="5">
        <output id="g-ps-val-out"></output>
      </label>
    </div>
    <p class="figure-readout" id="g-readout"></p>`;
  host.appendChild(el);

  const canvas = el.querySelector('canvas');
  const rhoIn = el.querySelector('#g-rho');
  const psAgeIn = el.querySelector('#g-ps-age');
  const psValIn = el.querySelector('#g-ps-val');
  const readout = el.querySelector('#g-readout');
  const t = theme(el);

  function draw() {
    const rho = +rhoIn.value / 100;
    // Perceptual separability can fail in two independent ways, and they are
    // different claims. psAge: how old the face looks depends on the word.
    // psVal: how bad the word seems depends on the face. A model can violate
    // one and hold the other, so they get one control each.
    const psAge = +psAgeIn.value / 100;
    const psVal = +psValIn.value / 100;
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    // Leave room below the plot for both the level names and the axis title;
    // sizing on the smaller dimension alone pushed the title off the canvas.
    const size = Math.min(w - 36, h - 44);
    const ox = (w - size) / 2, oy = 4;
    const u2px = (u) => ox + ((u + 2.2) / 4.4) * size;
    const v2py = (v) => oy + size - ((v + 2.2) / 4.4) * size;

    // Decision bounds: the participant splits the space in two on each axis.
    ctx.strokeStyle = t.grid;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(u2px(0), oy); ctx.lineTo(u2px(0), oy + size);
    ctx.moveTo(ox, v2py(0)); ctx.lineTo(ox + size, v2py(0));
    ctx.stroke();
    ctx.setLineDash([]);

    // Four stimuli at the corners. The separability failure moves the two
    // "old" stimuli along the valence axis -- the level of one dimension
    // changing the perceived value of the other.
    // The unpleasant stimuli move along the age axis; the old stimuli move
    // along the valence axis. Each shift is one dimension's percept being
    // dragged by the other dimension's level.
    const cells = [
      { mx: -1, my: -1, name: 'young+good' },
      { mx: -1 + psAge, my: 1, name: 'young+bad' },
      { mx: 1, my: -1 + psVal, name: 'old+good' },
      { mx: 1 + psAge, my: 1 + psVal, name: 'old+bad' },
    ];

    const sd = 0.62;
    cells.forEach((c, i) => {
      // Draw the 1- and 2-SD contours of a bivariate normal with correlation
      // rho: an ellipse rotated 45 degrees, with axes from the eigenvalues.
      const ang = rho === 0 ? 0 : Math.PI / 4 * Math.sign(rho);
      const l1 = sd * Math.sqrt(1 + Math.abs(rho));
      const l2 = sd * Math.sqrt(1 - Math.abs(rho));
      // One contour per cloud. Two rings per stimulus made sixteen curves on a
      // small canvas and read as noise.
      const k = 1.6;
      ctx.beginPath();
      for (let a = 0; a <= TAU + 0.01; a += 0.06) {
        const ex = Math.cos(a) * l1 * k;
        const ey = Math.sin(a) * l2 * k;
        const x = c.mx + ex * Math.cos(ang) - ey * Math.sin(ang);
        const y = c.my + ex * Math.sin(ang) + ey * Math.cos(ang);
        if (a === 0) ctx.moveTo(u2px(x), v2py(y)); else ctx.lineTo(u2px(x), v2py(y));
      }
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? t.aFill : t.bFill;
      ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = i % 2 === 0 ? t.a : t.b;
      ctx.lineWidth = 2;
      ctx.stroke();

      // The mean of the distribution. Where a cloud sits is the parameter the
      // model estimates; the spread around it is the noise, and without a
      // marked centre the two are easy to conflate.
      const [mxp, myp] = [u2px(c.mx), v2py(c.my)];
      ctx.beginPath();
      ctx.moveTo(mxp - 5, myp); ctx.lineTo(mxp + 5, myp);
      ctx.moveTo(mxp, myp - 5); ctx.lineTo(mxp, myp + 5);
      ctx.strokeStyle = i % 2 === 0 ? t.a : t.b;
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    ctx.fillStyle = t.axis;
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('young', u2px(-1), oy + size + 15);
    ctx.fillText('old', u2px(1), oy + size + 15);
    ctx.font = '10px Inter, sans-serif';
    ctx.fillText('age of the face', u2px(0), oy + size + 29);

    ctx.save();
    ctx.translate(ox - 10, oy + size / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('bad', size / 2 - 13, 0);
    ctx.fillText('good', -size / 2 + 13, 0);
    ctx.font = '10px Inter, sans-serif';
    ctx.fillText('valence of the word', 0, -13);
    ctx.restore();

    // A confusion matrix implied by the picture: the chance of landing in each
    // quadrant, which is exactly the data a participant produces.
    const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
    const rows = cells.map((c) => {
      const px = Phi(c.mx / sd), py = Phi(c.my / sd);
      // Correlation pulls probability onto the matching diagonal.
      const adj = rho * 0.18;
      const q = [
        (1 - px) * (1 - py) + adj, (1 - px) * py - adj,
        px * (1 - py) - adj, px * py + adj,
      ].map((v) => Math.max(0.01, v));
      const s = q.reduce((a, b) => a + b, 0);
      return q.map((v) => v / s);
    });

    const order = [0, 1, 2, 3];
    const names = ['y+g', 'y+b', 'o+g', 'o+b'];
    const cm = el.querySelector('#grt-confusion');
    cm.innerHTML =
      '<div class="cm-title">implied responses</div>'
      + '<table><thead><tr><th></th>'
      + names.map((n) => `<th>${n}</th>`).join('')
      + '</tr></thead><tbody>'
      + order.map((r) => `<tr><th>${names[r]}</th>`
        + rows[r].map((v, c) => {
          const hit = r === c;
          return `<td class="${hit ? 'is-hit' : ''}" style="--v:${v.toFixed(2)}">`
            + `${Math.round(v * 100)}</td>`;
        }).join('') + '</tr>').join('')
      + '</tbody></table>';

    const parts = [];
    if (Math.abs(rho) > 0.05) {
      parts.push('the two features are <b>not registered independently</b> within '
        + 'a stimulus (perceptual independence fails)');
    }
    if (Math.abs(psAge) > 0.05) {
      parts.push('how <b>old</b> the face looks depends on which word is beside '
        + 'it (separability fails for age)');
    }
    if (Math.abs(psVal) > 0.05) {
      parts.push('how <b>bad</b> the word seems depends on the age of the face '
        + '(separability fails for valence)');
    }
    readout.innerHTML = parts.length
      ? `Here, ${parts.join('; and ')}. Each shows up differently in the error `
        + `pattern, which is how they can be told apart.`
      : 'Independent and separable: the four clouds are round and square to the '
        + 'axes, and errors on one feature tell you nothing about the other.';
  }

  const sync = () => {
    el.querySelector('#g-rho-out').textContent = (+rhoIn.value / 100).toFixed(2);
    const fmt = (v) => (+v === 0 ? 'none' : (+v / 100).toFixed(2));
    el.querySelector('#g-ps-age-out').textContent = fmt(psAgeIn.value);
    el.querySelector('#g-ps-val-out').textContent = fmt(psValIn.value);
    draw();
  };
  rhoIn.addEventListener('input', sync);
  psAgeIn.addEventListener('input', sync);
  psValIn.addEventListener('input', sync);
  window.addEventListener('resize', draw);
  sync();
}

// Abramowitz & Stegun 7.1.26. Accurate to ~1e-7, which is far beyond what a
// 260-pixel figure can show.
function erf(x) {
  const s = Math.sign(x);
  x = Math.abs(x);
  const t_ = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t_ - 1.453152027) * t_) + 1.421413741) * t_
    - 0.284496736) * t_ * t_ * Math.exp(-x * x) - 0.254829592 * t_ * Math.exp(-x * x);
  return s * y;
}

// ---------------------------------------------------------------- capacity

/**
 * The capacity coefficient, drawn as the race it describes.
 *
 * Left: how quickly each condition finishes. Right: C(t), the ratio that says
 * whether handling two features cost anything. The control is the true
 * capacity, so the reader can see what a value of 1 looks like before being
 * shown an estimate of one.
 */
export function capacityFigure(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    ${comboLegend([
      { tone: 'a', title: 'one feature',
        rows: [{ face: 'om1', word: 'Good', tone: 'good' }] },
      { tone: 'b', title: 'both features',
        rows: [{ face: 'om1', word: 'Bad', tone: 'bad' }] },
    ])}
    <div class="figure-split">
      <canvas class="figure-canvas" height="200"></canvas>
      <canvas class="figure-canvas" height="200"></canvas>
    </div>
    <div class="figure-controls">
      <label>Cost of doing both
        <input type="range" id="c-cap" min="50" max="150" value="100" step="2">
        <output id="c-cap-out"></output>
      </label>
    </div>
    <p class="figure-readout" id="c-readout"></p>`;
  host.appendChild(el);

  const [left, right] = el.querySelectorAll('canvas');
  const capIn = el.querySelector('#c-cap');
  const readout = el.querySelector('#c-readout');
  const t = theme(el);

  function draw() {
    const cap = +capIn.value / 100;   // 1 = unlimited capacity
    const rate = 2.4;
    // Exponential channels. Under AND (exhaustive) responding the double-target
    // finish time is the slower of two; `cap` scales the double-target rate.
    const F1 = (x) => 1 - Math.exp(-rate * x);
    const F2 = (x) => (1 - Math.exp(-rate * cap * x)) ** 2;

    {
      const { ctx, w, h } = fitCanvas(left);
      ctx.clearRect(0, 0, w, h);
      const pad = 28;
      const x2px = (x) => pad + (x / 2.2) * (w - pad * 1.5);
      const y2px = (p) => h - pad - p * (h - pad * 1.8);
      drawAxes(ctx, w, h, pad, t, 'time (s)');
      const line = (f, colour, label_, ly) => {
        ctx.beginPath();
        for (let x = 0; x <= 2.2; x += 0.02) {
          const px = x2px(x), py = y2px(f(x));
          if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = colour; ctx.font = '12px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(label_, pad + 4, ly);
      };
      line(F1, t.a, '', 16);
      line(F2, t.b, '', 32);
      ctx.fillStyle = t.axis; ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('finished', w - pad / 2, y2px(1) + 4);
    }

    {
      const { ctx, w, h } = fitCanvas(right);
      ctx.clearRect(0, 0, w, h);
      const pad = 28;
      const x2px = (x) => pad + (x / 2.2) * (w - pad * 1.5);
      const c2py = (c) => h - pad - ((c - 0.3) / 1.5) * (h - pad * 1.8);
      drawAxes(ctx, w, h, pad, t, 'time (s)');

      // The UCIP reference line. A reader should see where 1 is before being
      // told a number is near it.
      ctx.strokeStyle = t.accent;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad, c2py(1)); ctx.lineTo(w - pad / 2, c2py(1));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = t.accent; ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('C = 1, no cost', pad + 4, c2py(1) - 6);

      // C_AND(t) = [log F_A + log F_B] / log F_AB
      ctx.beginPath();
      let started = false;
      for (let x = 0.08; x <= 2.2; x += 0.02) {
        const num = 2 * Math.log(Math.max(F1(x), 1e-9));
        const den = Math.log(Math.max(F2(x), 1e-9));
        const c = num / den;
        if (!isFinite(c)) continue;
        const px = x2px(x), py = c2py(Math.min(1.8, Math.max(0.3, c)));
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = cap < 0.97 ? t.warn : cap > 1.03 ? t.b : t.a;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = t.axis; ctx.textAlign = 'left';
      ctx.fillText('C(t)', pad + 4, 16);
    }

    readout.innerHTML = cap < 0.97
      ? 'Below one: the second feature <b>slowed the first down</b>. Limited capacity.'
      : cap > 1.03
        ? 'Above one: handling both was <b>faster than it should have been</b>. Super capacity.'
        : 'At one: the two features are handled as if each were alone. '
          + 'This is the independent, unlimited-capacity benchmark.';
  }

  const sync = () => {
    const c = +capIn.value / 100;
    el.querySelector('#c-cap-out').textContent =
      c < 0.97 ? 'costly' : c > 1.03 ? 'helpful' : 'no cost';
    draw();
  };
  capIn.addEventListener('input', sync);
  window.addEventListener('resize', draw);
  sync();
}

// ---------------------------------------------------------------- your path

/**
 * The reader's own three verdicts, as a path.
 *
 * A single session is one line, not a flow -- an alluvial needs many units.
 * When participant counts are available this should draw them underneath and
 * put the reader's line on top; until then it draws the reader alone and says
 * so rather than implying a comparison that does not exist.
 */
// How the study's 97 participants came out at each stage, from the manuscript.
// Only the marginals: the joint pattern is not on this machine, so a reader can
// be told how common their answer was at one stage at a time, and cannot be
// placed on a particular ribbon of the figure further up the page.
const SAMPLE_N = 97;
const SAMPLE_INDEPENDENT = { perceptual: 69, attention: 81, architecture: 10 };

export function verdictPath(host, verdicts) {
  host.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'verdict-path';
  const stages = [
    { key: 'perceptual', label: 'Perception' },
    { key: 'attention', label: 'Attention' },
    { key: 'architecture', label: 'Architecture' },
  ];
  el.innerHTML = stages.map((s) => {
    const v = verdicts[s.key] || { text: '—', state: 'unknown' };
    const held = SAMPLE_INDEPENDENT[s.key];
    // Every one of the study's participants got an answer at every stage, so
    // there is no sample figure to compare an unresolved result against.
    const common = v.state === 'unknown'
      ? 'nothing to compare'
      : `like ${v.state === 'held' ? held : SAMPLE_N - held} of the ${SAMPLE_N}`;
    return `<div class="vp-node is-${v.state}">
      <div class="vp-stage">${s.label}</div>
      <div class="vp-verdict">${v.text}</div>
      <div class="vp-common">${common}</div>
    </div>`;
  }).join('<div class="vp-link" aria-hidden="true"></div>');
  host.appendChild(el);
}

/**
 * What "violated" actually means in the study figure.
 *
 * The alluvial figure prints the same word over three columns, and behind it
 * are three different operations with three different numbers of chances to
 * fail. A stage counts as independent only if every sub-test inside it
 * passes, so a single failure anywhere turns the row red. That rule is doing
 * real work -- capacity is red for nearly everyone partly because it has four
 * hurdles rather than one -- and a reader who meets the figure without it
 * will read three comparable bars where there are none.
 *
 * Clicking a cell flips it, because the fastest way to learn an AND rule is
 * to break it. Per-cell failure rates are the study's own, from
 * main_markup_2026-10-22.tex; mRTi is reported only as a count of targets
 * failed, so its cells carry no individual rate.
 */
export function violationScorecard(host) {
  const el = document.createElement('div');
  el.className = 'figure';
  el.innerHTML = `
    <div class="scorecard" id="vs-grid"></div>
    <div class="figure-controls">
      <span>Show</span>
      <button class="figure-button" type="button" data-preset="clean">
        a participant who passes everything</button>
      <button class="figure-button" type="button" data-preset="typical">
        a typical one</button>
    </div>
    <p class="figure-readout" id="vs-readout" aria-live="polite"></p>`;
  host.appendChild(el);

  const grid = el.querySelector('#vs-grid');
  const readout = el.querySelector('#vs-readout');

  // `fail` is the proportion of the study's 97 participants for whom that
  // single sub-test came out violated. GRT's three are from the model-fit
  // section, capacity's four from the per-conjunction breakdown.
  const STAGES = [
    {
      name: 'Perception', method: 'GRT', violated: 28,
      asks: 'Are the two features registered apart?',
      basis: 'which of twelve models fits best, by AICc',
      cells: [
        { label: 'independence', fail: 0.19 },
        { label: 'separable, age', fail: 0.06 },
        { label: 'separable, valence', fail: 0.05 },
      ],
    },
    {
      name: 'Attention', method: 'mRTi', violated: 16,
      asks: 'Can the irrelevant feature be ignored?',
      basis: 'a KS test on whole response-time distributions, per target',
      cells: [
        { label: 'Old' }, { label: 'Young' },
        { label: 'Negative' }, { label: 'Positive' },
      ],
    },
    {
      name: 'Architecture', method: 'capacity', violated: 87,
      asks: 'Does handling both at once cost anything?',
      basis: 'C(t) classified unlimited, limited or super, per conjunction',
      cells: [
        { label: 'old + neg', fail: 0.526 },
        { label: 'old + pos', fail: 0.639 },
        { label: 'young + neg', fail: 0.485 },
        { label: 'young + pos', fail: 0.546 },
      ],
    },
  ];

  // true = this sub-test passed. Starts on the rare participant who passes
  // everything, so the first flip is the one that teaches the rule.
  const state = STAGES.map((s) => s.cells.map(() => true));

  const PRESETS = {
    clean: STAGES.map((s) => s.cells.map(() => true)),
    // The modal profile in the study: clean through perception and attention,
    // then three of the four conjunctions fail.
    typical: [[true, true, true], [true, true, true, true],
              [false, false, true, false]],
  };

  function build() {
    grid.innerHTML = '';
    STAGES.forEach((stage, si) => {
      const row = document.createElement('div');
      row.className = 'sc-row';
      row.innerHTML = `
        <div class="sc-name">
          <b>${stage.name}</b>
          <span class="sc-method">${stage.method}</span>
          <span class="sc-asks">${stage.asks}</span>
          <span class="sc-base">${stage.violated} of 97 failed this stage</span>
        </div>
        <div class="sc-cells" role="group" aria-label="${stage.name} sub-tests"></div>
        <div class="sc-verdict"></div>`;
      const cells = row.querySelector('.sc-cells');
      stage.cells.forEach((cell, ci) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sc-cell';
        b.innerHTML = `<span class="sc-mark"></span>
          <span class="sc-label">${cell.label}</span>
          <span class="sc-rate">${cell.fail === undefined ? ''
            : `${Math.round(cell.fail * 100)}% fail this`}</span>`;
        b.addEventListener('click', () => {
          state[si][ci] = !state[si][ci];
          paint();
        });
        cells.appendChild(b);
      });
      grid.appendChild(row);
    });
  }

  function paint() {
    const rows = grid.querySelectorAll('.sc-row');
    let stagesFailed = 0;
    STAGES.forEach((stage, si) => {
      const held = state[si].every(Boolean);
      if (!held) stagesFailed += 1;
      const row = rows[si];
      row.querySelectorAll('.sc-cell').forEach((b, ci) => {
        const ok = state[si][ci];
        b.classList.toggle('is-pass', ok);
        b.classList.toggle('is-fail', !ok);
        b.setAttribute('aria-pressed', String(!ok));
        b.querySelector('.sc-mark').textContent = ok ? '✓' : '✗';
      });
      const v = row.querySelector('.sc-verdict');
      v.className = `sc-verdict ${held ? 'is-held' : 'is-failed'}`;
      const n = state[si].filter((x) => !x).length;
      v.innerHTML = `<b>${held ? 'independent' : 'violated'}</b>
        <span>${held ? `all ${state[si].length} passed`
          : `${n} of ${state[si].length} failed`}</span>`;
    });
    say(stagesFailed);
  }

  function say(stagesFailed) {
    const capFails = state[2].filter((x) => !x).length;
    readout.innerHTML = stagesFailed === 0
      ? 'Every sub-test passes, so all three stages read independent. This is '
        + 'the rare case: 10 of the 97 participants in the study managed it. '
        + '<b>Flip any one cell</b> and watch its whole row turn over — that '
        + 'is the rule the figure below is built on.'
      : `${stagesFailed === 1 ? 'One stage reads' : `${stagesFailed} stages read`}
         violated. A stage needs <b>every</b> sub-test inside it to pass, so
         one failure is the same as four: the row says violated either way,
         and the figure below records it as one ribbon changing colour.
         ${capFails === 0 ? ''
           : capFails === 1
             ? ' Architecture is the clearest case: one of its four '
               + 'conjunctions was enough to lose the row.'
             : ` Architecture is counted violated here on ${capFails} of its `
               + 'four conjunctions — but one would have done it.'}`;
  }

  el.querySelectorAll('[data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      PRESETS[b.dataset.preset].forEach((row, i) => {
        row.forEach((v, j) => { state[i][j] = v; });
      });
      paint();
    });
  });

  build();
  paint();
}

// ------------------------------------------------- results, from real fits

/**
 * One result panel: a figure drawn from the reader's own fit, and the verdict
 * it collapses to.
 *
 * `title` labels each canvas; `draw` receives the canvas and the theme. The
 * verdict box reuses the scorecard's green/red, because the scorecard is where
 * the reader learned what "violated" means and a result that announces it in
 * different colours reads as a different claim.
 */
function resultFigure(host, panels, verdict) {
  const el = document.createElement('div');
  el.className = 'figure result-figure';
  el.innerHTML =
    `<div class="rf-panels">${panels.map((p) => `
       <div class="rf-col">
         <div class="tp-label">${p.title}</div>
         <canvas class="figure-canvas" height="${p.height || 210}"></canvas>
         ${p.note ? `<p class="rf-note">${p.note}</p>` : ''}
       </div>`).join('')}</div>
     <div class="sc-verdict is-${verdict.state}">
       <b>${verdict.label}</b><span>${verdict.detail}</span>
     </div>`;
  host.appendChild(el);

  const t = theme(el);
  const canvases = [...el.querySelectorAll('canvas')];
  const draw = () => panels.forEach((p, i) => p.draw(canvases[i], t));
  draw();
  window.addEventListener('resize', draw);
  return draw;
}

/** A linear scale, as the pair of functions a canvas actually needs. */
function scale(d0, d1, p0, p1) {
  const span = (d1 - d0) || 1;
  return (v) => p0 + ((v - d0) / span) * (p1 - p0);
}

/**
 * How the page turns P(perceptual independence) into a word.
 *
 * Exported because "Where you landed" in index.html needs the same three bands
 * and the panel above it must not disagree. The page's own line is that "no
 * answer" is a result, so the middle band exists and is not a rounding of the
 * other two.
 */
export function piVerdict(p) {
  if (p >= 0.5) return { text: 'independent', state: 'held' };
  if (p >= 0.25) return { text: 'unresolved', state: 'unknown' };
  return { text: 'not independent', state: 'failed' };
}

/**
 * The GRIN result: the reader's own perceptual space, then the three
 * probabilities read off it.
 *
 * The left panel is the whole fit. GRIN's twelve parameters are exactly four
 * means and four correlations in an identified coordinate system -- the bound
 * is fixed at 0 on each dimension and both variances at 1 (see
 * ~/projects/grin/docs/GRT_model_spec.md), so (zx_i, zy_i) places stimulus i
 * and rho_i tilts it, and there is nothing left over for a table to add. The
 * printed version of this panel was twelve rows of four columns, which is the
 * same information arranged so that nobody reads it.
 *
 * It is drawn in the same visual language as the teaching figure on the GRT
 * tab, down to the 1.6-SD contour and the dashed bounds, so a reader who has
 * just been shown what a tilted cloud means sees their own.
 *
 * The right panel is the three questions the fit answers. Perceptual
 * independence is "is rho 0 for every stimulus"; separability of age is
 * "zx_0 = zx_1 and zx_2 = zx_3", and of valence "zy_0 = zy_2 and zy_1 = zy_3".
 * Those are claims about the left panel's geometry -- round clouds, and columns
 * and rows that line up -- so the two panels are one picture read twice.
 *
 * No intervals, matching the capacity panel and the decision of 2026-12-03.
 * The widths are in `fit` and the panel says instead how many trials produced
 * them, which is the fact that governs how far to trust the shape.
 */
export function grinResult(host, data) {
  const { zx, zy, rho, p_corr: pc, p_sep: ps, trials } = data;
  const nTrials = trials.reduce((a, b) => a + b, 0);
  const minTrials = Math.min(...trials);

  // Square, centred, and just wide enough to hold every cloud with its 1.6-SD
  // contour and a little air. Driven by the fit rather than fixed: a confident
  // one puts means past 3 and would be clipped, and a flat one -- which is what
  // 12 trials per stimulus usually gives -- sat in the middle of a window twice
  // the size it needed, four clouds bunched around the origin with the axis
  // labels stranded at the edge.
  const CONTOUR = 1.6;
  const reach = Math.max(...zx.map(Math.abs), ...zy.map(Math.abs))
    + CONTOUR + 0.5;

  const spacePanel = (canvas, t) => {
    const { ctx, w, h } = fitCanvas(canvas);
    const padT = 8, padB = 20;
    const size = Math.min(w - 20, h - padT - padB);
    const ox = (w - size) / 2;
    const x = scale(-reach, reach, ox, ox + size);
    const y = scale(-reach, reach, padT + size, padT);

    ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x(0), padT); ctx.lineTo(x(0), padT + size);
    ctx.moveTo(ox, y(0)); ctx.lineTo(ox + size, y(0));
    ctx.stroke(); ctx.setLineDash([]);

    // Ends of each axis, not a tick scale. The numbers are z-scores against a
    // bound at 0 and nobody reads this panel for their value; what it is read
    // for is which side of each bound a face landed on. Level 1 of a dimension
    // sits below its bound and level 2 above (GRIN's sign convention), so young
    // is left of centre and pleasant below it.
    ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('young', ox + size * 0.18, padT + size + 13);
    ctx.fillText('old', ox + size * 0.82, padT + size + 13);
    [['bad', 0.18], ['good', 0.82]].forEach(([label, at]) => {
      ctx.save();
      ctx.translate(ox - 3, padT + size * at);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    });

    // Stimulus order is GRIN's: A1B1, A1B2, A2B1, A2B2, with A = age and
    // B = valence, so index 0 and 1 are the young faces and 0 and 2 the
    // pleasant ones. www/task.js STIMULI is the single definition of that.
    zx.forEach((mx, i) => {
      const my = zy[i], r = rho[i];
      // Unit variances, so the covariance is [[1, r], [r, 1]]: eigenvalues
      // 1 +/- r on the two diagonals, hence a 45-degree tilt whose sign is the
      // sign of r. Same construction as the teaching figure on the GRT tab.
      const ang = r === 0 ? 0 : (Math.PI / 4) * Math.sign(r);
      const l1 = Math.sqrt(1 + Math.abs(r)), l2 = Math.sqrt(1 - Math.abs(r));
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.06) {
        const ex = Math.cos(a) * l1 * CONTOUR, ey = Math.sin(a) * l2 * CONTOUR;
        const px = mx + ex * Math.cos(ang) - ey * Math.sin(ang);
        const py = my + ex * Math.sin(ang) + ey * Math.cos(ang);
        if (a === 0) ctx.moveTo(x(px), y(py)); else ctx.lineTo(x(px), y(py));
      }
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? t.aFill : t.bFill;
      ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = i % 2 === 0 ? t.a : t.b;
      ctx.lineWidth = 2; ctx.stroke();

      // Where the cloud sits is the estimate; the spread around it is the
      // model's noise, and without a marked centre the two read as one thing.
      ctx.beginPath();
      ctx.moveTo(x(mx) - 4, y(my)); ctx.lineTo(x(mx) + 4, y(my));
      ctx.moveTo(x(mx), y(my) - 4); ctx.lineTo(x(mx), y(my) + 4);
      ctx.lineWidth = 2; ctx.stroke();
    });
  };

  const bars = [
    { label: 'independent', p: pc.pi },
    { label: 'separable, age', p: ps.A },
    { label: 'separable, valence', p: ps.B },
  ];

  const probPanel = (canvas, t) => {
    const { ctx, w, h } = fitCanvas(canvas);
    const padL = 108, padR = 14, padT = 16, padB = 26;
    const x = scale(0, 1, padL, w - padR);
    const row = (h - padT - padB) / bars.length;

    ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'center';
    [0, 0.5, 1].forEach((v) => ctx.fillText(v.toFixed(1), x(v), h - padB + 14));

    // The line the verdict is read against, drawn before the bars so a bar
    // that crosses it stays readable over it.
    ctx.strokeStyle = t.accent; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x(0.5), padT - 6); ctx.lineTo(x(0.5), h - padB);
    ctx.stroke(); ctx.setLineDash([]);

    bars.forEach((b, i) => {
      const cy = padT + row * (i + 0.5);
      const bh = Math.min(16, row * 0.5);
      ctx.fillStyle = t.grid; ctx.globalAlpha = 0.35;
      ctx.fillRect(padL, cy - bh / 2, x(1) - padL, bh);
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.p >= 0.5 ? t.a : t.warn;
      ctx.fillRect(padL, cy - bh / 2, Math.max(1, x(b.p) - padL), bh);

      ctx.fillStyle = t.ink; ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(b.label, padL - 8, cy + 3);
      // At the end of the track, not the end of the bar. Inside the bar it
      // read as a second label, and a value that moves with the bar makes the
      // three rows impossible to compare down the column.
      ctx.fillText(b.p.toFixed(2), x(1) - 4, cy - bh / 2 - 4);
    });

    ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('probability the property holds', (padL + x(1)) / 2, padT - 8);
  };

  const v = piVerdict(pc.pi);
  const detail = v.state === 'held'
    ? 'the four clouds came out round enough that nothing argues against '
      + 'perceiving age and valence separately'
    : v.state === 'failed'
      ? 'at least one cloud is tilted: how pleasant a face looked moved with '
        + 'how old it looked, within the same face'
      : `${nTrials} identification trials, ${minTrials} for the sparsest `
        + 'stimulus. The fit is honest about how little that is, and lands '
        + 'between the two answers rather than on one';

  return resultFigure(host, [
    { title: 'the space your four faces landed in',
      draw: spacePanel,
      note: 'each cloud is one face type as the model thinks you saw it. a '
          + 'round cloud means the two features did not move together; a '
          + 'tilted one means they did.' },
    { title: 'what that space says',
      draw: probPanel,
      note: 'to the right of the line the property holds, to the left it '
          + 'fails. near the line the session was too short to say.' },
  ], { state: v.state, label: v.text, detail });
}

/**
 * The workload-capacity result: the channels' own CDFs against the one the
 * joint condition produced, then C(t) beside them.
 *
 * The left panel is the comparison the capacity statistic is a summary of.
 * Under AND, independence predicts the joint curve exactly, as the product
 * F_A x F_B -- so the dotted line is a prediction with no free parameters, and
 * the gap between it and the observed joint curve is the whole result. The
 * right panel is that gap expressed as one number per moment, which is what
 * C(t) is, against the line at 1 where observation matches prediction.
 *
 * Drawn at every observed response rather than on a grid: the estimator is the
 * Nelson-Aalen C_AND, which is a step function of the reader's own response
 * times, so its raggedness is itself a fact about their data. The drawn range
 * stops where any condition has run out of responses -- see
 * `capacity_and_curve` in R/capacity_classic.R for why that is not a cosmetic
 * trim.
 *
 * No band on either panel. The Beta machinery is there in R and the extra
 * dimension costs more legibility here than it buys.
 */
export function capacityResult(host, data) {
  const { curves, curve, verdict, n_trials: n, needed } = data;
  const times = curves.map((r) => r.time);
  const t0 = Math.min(...times), t1 = Math.max(...times);

  const cdfPanel = (canvas, t) => {
    const { ctx, w, h } = fitCanvas(canvas);
    const padL = 34, padR = 10, padB = 26, padT = 10;
    const x = scale(t0, t1, padL, w - padR);
    const y = scale(0, 1, h - padB, padT);

    ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, h - padB); ctx.lineTo(w - padR, h - padB);
    ctx.moveTo(padL, h - padB); ctx.lineTo(padL, padT);
    ctx.stroke();
    ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'right';
    [0, 0.5, 1].forEach((v) => ctx.fillText(String(v), padL - 4, y(v) + 3));
    ctx.textAlign = 'center';
    ctx.fillText(`${t0.toFixed(2)}s`, padL, h - padB + 14);
    ctx.fillText(`${t1.toFixed(2)}s`, w - padR, h - padB + 14);

    ctx.strokeStyle = t.grid; ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y(0.5)); ctx.lineTo(w - padR, y(0.5));
    ctx.stroke(); ctx.globalAlpha = 1;

    const line = (key, colour, width, dash) => {
      ctx.beginPath();
      curves.forEach((r, i) => {
        const px = x(r.time), py = y(r[key]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = colour; ctx.lineWidth = width;
      if (dash) ctx.setLineDash(dash);
      ctx.stroke(); ctx.setLineDash([]);
    };

    // The gap between predicted and observed, shaded before the lines so the
    // lines stay readable over it.
    ctx.beginPath();
    curves.forEach((r, i) => {
      const px = x(r.time), py = y(r.F_pred);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    [...curves].reverse().forEach((r) => ctx.lineTo(x(r.time), y(r.F_joint)));
    ctx.closePath();
    ctx.fillStyle = t.warn; ctx.globalAlpha = 0.22;
    ctx.fill(); ctx.globalAlpha = 1;

    line('F_A', t.a, 1.75);
    line('F_B', t.b, 1.75);
    line('F_pred', t.accent, 2.5, [5, 4]);
    line('F_joint', t.ink, 2.5);
  };

  const cPanel = (canvas, t) => {
    const { ctx, w, h } = fitCanvas(canvas);
    const padL = 34, padR = 10, padB = 26, padT = 10;
    const cs = curve.map((r) => r.C).filter((v) => Number.isFinite(v));
    // Centred on 1 and wide enough to hold the curve. A fixed window would
    // either clip a real excursion or flatten a small one into a straight
    // line, and both misreport the result.
    const reach = Math.max(0.35, ...cs.map((v) => Math.abs(v - 1))) * 1.15;
    const x = scale(t0, t1, padL, w - padR);
    const y = scale(1 - reach, 1 + reach, h - padB, padT);

    ctx.strokeStyle = t.axis; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, h - padB); ctx.lineTo(w - padR, h - padB);
    ctx.moveTo(padL, h - padB); ctx.lineTo(padL, padT);
    ctx.stroke();
    ctx.fillStyle = t.axis; ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'right';
    [1 - reach, 1, 1 + reach].forEach(
      (v) => ctx.fillText(v.toFixed(2), padL - 4, y(v) + 3));
    ctx.textAlign = 'center';
    ctx.fillText(`${t0.toFixed(2)}s`, padL, h - padB + 14);
    ctx.fillText(`${t1.toFixed(2)}s`, w - padR, h - padB + 14);

    // The line the whole panel is read against.
    ctx.strokeStyle = t.accent; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, y(1)); ctx.lineTo(w - padR, y(1));
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = t.accent; ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('1 = exactly as predicted', padL + 4, y(1) - 5);

    ctx.beginPath();
    let started = false;
    curve.forEach((r) => {
      if (!Number.isFinite(r.C)) return;
      const px = x(r.time), py = y(r.C);
      if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = t.ink; ctx.lineWidth = 2.5;
    ctx.stroke();
  };

  // R's own verdict string, not a threshold reapplied here. "abstain" is a
  // third outcome rather than a soft failure: the question went unanswered,
  // and the detail says what it would take to answer it.
  //
  // `ucip` is unreachable from what the page now feeds this. The estimator is
  // the Houpt-Townsend test, and a test that does not reject is an abstention,
  // not a finding of independence -- which is the page's own argument about the
  // D-score, applied to itself. The branch is kept because `capacity_fit` in
  // R/capacity.R can still return it, and falling through to "no answer" would
  // report the opposite of what that verdict means.
  const counts = Object.keys(n).map((k) => `${k} ${n[k]}`).join(', ');
  const box = {
    ucip: { state: 'held', label: 'independent',
            detail: 'handling both together cost you no more than the two '
                  + 'channels on their own predicted' },
    limited: { state: 'failed', label: 'violated',
               detail: 'handling both together cost you more than the two '
                     + 'channels on their own predicted' },
    super: { state: 'failed', label: 'violated',
             detail: 'handling both together went faster than the two '
                   + 'channels on their own predicted' },
  }[verdict] || {
    state: 'unknown', label: 'no answer',
    // Two different abstentions, and saying the wrong one is worse than saying
    // nothing. Short of the trial floor, the session is the reason. Past it,
    // the trials are there and the effect is simply too small to separate from
    // no effect at all -- telling someone they need 30 when they have 40 reads
    // as a bug in the page.
    detail: Math.min(...Object.values(n)) < needed
      ? `${counts} usable trials, and about ${needed} per condition are needed `
        + 'before this question can even point in a direction'
      : `${counts} usable trials, which is enough to have found a large `
        + 'effect. Whatever is there is too small for this many trials to '
        + 'separate from nothing at all',
  };

  return resultFigure(host, [
    { title: 'one channel at a time, against both',
      draw: cdfPanel,
      note: 'dotted: what the two channels predict for both together, if they '
          + 'do not interfere. solid: what both together actually did.' },
    { title: 'the same gap, as capacity',
      draw: cPanel,
      note: 'below the line, both together cost you more than the channels '
          + 'predicted; above it, less.' },
  ], box);
}
