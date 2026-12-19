/*
 * Section 9: the two bars the uplift cannot separate, and what that costs.
 *
 * Two figures from one state, because they are two readings of the same
 * quantity and splitting their controls would let them disagree on screen.
 *
 * The first draws the helped and harmed shares as bars whose difference is the
 * observed uplift. Dragging the assumption slider grows both and never the gap.
 * That is the whole argument and it is better seen than described, which is why
 * it is a figure rather than a paragraph.
 *
 * The second prices it. Harm at the same rate as a gain reproduces the rest of
 * the page, and the panel says so. Above that the recommendation can change
 * inside a range the experiment cannot narrow, and the flip is drawn on the
 * slider's own track so a reader can see how much of the range disagrees.
 *
 * No timer and no animation. Everything is closed form, so a slider move is a
 * redraw rather than a simulation.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label } from './draw.js';
import { onScenario, scenario, money, percent, points, breakEven } from './scenario.js';
import { fréchet, strataAt, netValue, verdictAcross } from './strata.js';

let figure = null;

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-strata-canvas" class="dx-canvas"
              role="img" aria-label="The share of cases the change helped and the share it put off, drawn as two bars whose difference is the observed uplift and whose size the experiment cannot determine"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-treated"></i>Helped by the change</span>
        <span><i class="dx-swatch is-warn"></i>Put off by the change</span>
        <span><i class="dx-swatch is-truth"></i>The range the data allow</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>Observed uplift <output id="dx-s-uplift-out"></output></span>
          <input type="range" id="dx-s-uplift" min="-1" max="5" step="0.1" value="2" />
        </label>
        <label class="dx-control">
          <span>Harm you are ruling out before the data <output id="dx-s-assume-out"></output></span>
          <input type="range" id="dx-s-assume" min="0" max="100" step="1" value="0" />
        </label>
        <label class="dx-control">
          <span>Cost of putting one case off, against helping one <output id="dx-s-kappa-out"></output></span>
          <input type="range" id="dx-s-kappa" min="1" max="6" step="0.1" value="1" />
        </label>
      </div>
      <dl class="dx-stats">
        <div class="dx-stat is-treated">
          <dt>Helped</dt>
          <dd id="dx-s-helped">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Put off</dt>
          <dd id="dx-s-harmed">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Range the data allow</dt>
          <dd id="dx-s-range">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Recommendation</dt>
          <dd id="dx-s-verdict">&mdash;</dd>
        </div>
      </dl>
      <p class="dx-note" id="dx-s-note"></p>
    </div>`;
}

/** Everything both drawings and the readout need, from the three sliders. */
function compute() {
  const active = scenario();
  const uplift = Number(figure.els.uplift.value) / 100;
  const t = Number(figure.els.assume.value) / 100;
  const kappa = Number(figure.els.kappa.value);
  const p0 = active.baseline;
  const p1 = Math.min(0.999, Math.max(0.001, p0 + uplift));
  const bounds = fréchet(p0, p1);
  const here = strataAt(p0, p1, t);
  const value = active.valuePerResponse;
  const cost = active.costPerMessage;
  return {
    active, p0, p1, uplift: p1 - p0, kappa, t, bounds, here, value, cost,
    net: netValue(here.persuaded, here.putOff, value, kappa, cost),
    verdict: verdictAcross(p0, p1, value, kappa, cost),
  };
}

function draw() {
  const sized = fitCanvas(figure.canvas, 0.38);
  if (!sized) return;
  const { ctx, width, height } = sized;
  const colours = palette();
  const s = figure.state;

  const left = 104;
  const right = width - 16;
  const span = right - left;
  // One scale for both bars and the range, so the gap between the bars is the
  // uplift at the same scale as everything else.
  const ceiling = Math.max(s.bounds.upper, 0.02) * 1.12;
  const x = (share) => left + (share / ceiling) * span;

  const rowHelped = height * 0.26;
  const rowHarmed = height * 0.56;
  const barHeight = Math.min(32, height * 0.15);

  // The range the data allow, behind the bars.
  ctx.fillStyle = colours.panelDeep;
  ctx.fillRect(x(s.bounds.lower), rowHelped - barHeight * 0.78,
    Math.max(1, x(s.bounds.upper) - x(s.bounds.lower)), barHeight * 1.56);
  label(ctx, 'what the data allow', x(s.bounds.lower) + 4, rowHelped - barHeight * 1.05,
    colours.truth, { size: 10 });

  const bar = (row, share, fill, name) => {
    ctx.fillStyle = fill;
    ctx.fillRect(left, row - barHeight / 2, Math.max(0, x(share) - left), barHeight);
    label(ctx, name, left - 10, row, colours.ink, { align: 'right', size: 11, bold: true });
    label(ctx, percent(share, 1), x(share) + 6, row, colours.inkSoft, { size: 11 });
  };
  bar(rowHelped, s.here.persuaded, colours.treated, 'Helped');
  bar(rowHarmed, s.here.putOff, colours.warn, 'Put off');

  // The gap between the two bar ends is the uplift, and it never changes.
  const gapTop = rowHelped + barHeight / 2;
  const gapBottom = rowHarmed - barHeight / 2;
  dashedLine(ctx, [x(s.here.persuaded), gapTop], [x(s.here.persuaded), gapBottom], colours.truth);
  dashedLine(ctx, [x(s.here.putOff), gapTop], [x(s.here.putOff), gapBottom], colours.truth);
  const mid = (gapTop + gapBottom) / 2;
  dashedLine(ctx, [x(s.here.putOff), mid], [x(s.here.persuaded), mid], colours.ink, 1.5);
  label(ctx, `the uplift, ${points(s.uplift, 2)}`,
    (x(s.here.putOff) + x(s.here.persuaded)) / 2, mid - 10, colours.ink,
    { align: 'center', size: 11, bold: true });

  // The flip, on the same axis, so the reader sees which side of it they are on.
  if (s.verdict.flip !== null) {
    dashedLine(ctx, [x(s.verdict.flip), height * 0.08], [x(s.verdict.flip), height * 0.74],
      colours.good, 1.5);
    label(ctx, 'the call changes here', x(s.verdict.flip) + 6, height * 0.1,
      colours.good, { size: 10 });
  }

  // Axis.
  ctx.strokeStyle = colours.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, height * 0.78);
  ctx.lineTo(right, height * 0.78);
  ctx.stroke();
  for (let i = 0; i <= 4; i += 1) {
    const share = (ceiling * i) / 4;
    label(ctx, percent(share, 0), x(share), height * 0.86, colours.inkSoft,
      { align: 'center', size: 10 });
  }
  label(ctx, `share of ${s.active.people}`, (left + right) / 2, height * 0.96,
    colours.inkSoft, { align: 'center', size: 10 });
}

function readout() {
  const s = figure.state;
  const els = figure.els;
  els.upliftOut.textContent = points(s.uplift, 1);
  els.assumeOut.textContent = s.t === 0
    ? 'all of it'
    : `${(100 - Number(els.assume.value)).toFixed(0)}% of what is possible`;
  els.kappaOut.textContent = s.kappa === 1 ? 'the same' : `${s.kappa.toFixed(1)} times`;

  els.helped.textContent = percent(s.here.persuaded, 2);
  els.harmed.textContent = percent(s.here.putOff, 2);
  els.range.textContent = `${percent(s.bounds.lower, 2)} to ${percent(s.bounds.upper, 2)} helped`;
  els.verdict.textContent = s.net >= 0 ? 'Roll out' : 'Hold';

  const perUnit = money(Math.abs(s.net) * s.active.eligible);
  if (s.kappa === 1) {
    els.note.textContent = `With a case put off costing exactly what a case helped is worth, `
      + `the two shares cancel and only the uplift matters. That is the rule the rest of this `
      + `page uses, and against a break-even of ${points(breakEven(s.active), 2)} it says `
      + `${s.net >= 0 ? 'roll out' : 'hold'}. Raise the cost of harm and the slider above it `
      + `starts to matter.`;
    return;
  }
  if (s.verdict.settled) {
    els.note.textContent = `Every position the data allow gives the same answer, `
      + `${s.verdict.valueAtLower >= 0 ? 'roll out' : 'hold'}, worth about ${perUnit} across `
      + `the ${s.active.people}. This is a decision the experiment settles.`;
    return;
  }
  els.note.textContent = `The answer changes inside the range. About `
    + `${percent(s.verdict.rollOutFraction, 0)} of the positions the data allow say roll out and `
    + `the rest say hold, and nothing in this experiment chooses between them. The reader who `
    + `set the slider chose, and a larger sample would leave that choice exactly where it is.`;
}

function recompute() {
  figure.state = compute();
  readout();
  draw();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-strata-canvas'),
    state: null,
    els: {
      uplift: byId('dx-s-uplift'),
      assume: byId('dx-s-assume'),
      kappa: byId('dx-s-kappa'),
      upliftOut: byId('dx-s-uplift-out'),
      assumeOut: byId('dx-s-assume-out'),
      kappaOut: byId('dx-s-kappa-out'),
      helped: byId('dx-s-helped'),
      harmed: byId('dx-s-harmed'),
      range: byId('dx-s-range'),
      verdict: byId('dx-s-verdict'),
      note: byId('dx-s-note'),
    },
  };

  for (const control of ['uplift', 'assume', 'kappa']) {
    figure.els[control].addEventListener('input', recompute);
  }
  onResize(() => { if (figure.state) draw(); });
  onScenario(() => recompute());
  drawWhenStyled(() => { if (figure.state) draw(); });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = document.getElementById('dx-strata-mount');
if (host) mount(host);
