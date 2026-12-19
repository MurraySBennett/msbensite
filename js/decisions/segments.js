/*
 * Section 5: fitting each group alone against sharing strength across them.
 *
 * The six groups are deliberately unequal in size. Equal groups would hide the
 * effect this section is about, which is that partial pooling moves the small
 * groups a long way and the large groups barely at all, without being told
 * which is which.
 *
 * No timer here. One dataset is displayed and several hundred more are run
 * silently for the tally, all of it on the spot when a slider moves. A
 * caterpillar plot that redraws itself every few hundred milliseconds is
 * unreadable, and the tally is the quantitative claim the section rests on.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label } from './draw.js';
import { onScenario, scenario, count, points } from './scenario.js';
import { rng, normalDraw, binomialDraw, hierarchicalFit, shrinkageWeight } from './stats.js';

const GROUPS = [
  { name: 'Under 1 year', share: 0.30 },
  { name: '1 to 2 years', share: 0.22 },
  { name: '2 to 4 years', share: 0.18 },
  { name: '4 to 7 years', share: 0.14 },
  { name: '7 to 12 years', share: 0.10 },
  { name: 'Over 12 years', share: 0.06 },
];

const TALLY_RUNS = 400;

let figure = null;

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-segments-canvas" class="dx-canvas"
              role="img" aria-label="Six groups with their uplift estimated alone and estimated by sharing strength across the groups, against the truth each was generated from"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-alone"></i>Each group fitted alone</span>
        <span><i class="dx-swatch is-treated"></i>Strength shared across groups</span>
        <span><i class="dx-swatch is-truth"></i>The truth it was generated from</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>How much the groups really differ <output id="dx-g-spread-out"></output></span>
          <input type="range" id="dx-g-spread" min="0" max="40" step="1" value="4" />
        </label>
        <label class="dx-control">
          <span>People in the test <output id="dx-g-total-out"></output></span>
          <input type="range" id="dx-g-total" min="3000" max="60000" step="1000" value="12000" />
        </label>
        <label class="dx-control">
          <span>Average uplift across groups <output id="dx-g-mean-out"></output></span>
          <input type="range" id="dx-g-mean" min="-0.5" max="3" step="0.1" value="0.8" />
        </label>
        <div class="dx-buttons">
          <button type="button" class="dx-button" id="dx-g-new">Draw a new sample</button>
        </div>
      </div>
      <dl class="dx-stats">
        <div class="dx-stat">
          <dt>Estimated spread</dt>
          <dd id="dx-g-tau">&mdash;</dd>
        </div>
        <div class="dx-stat is-treated">
          <dt>Sharing is closer</dt>
          <dd id="dx-g-wins">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Error fitting alone</dt>
          <dd id="dx-g-alone">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Error sharing strength</dt>
          <dd id="dx-g-shared">&mdash;</dd>
        </div>
      </dl>
      <p class="dx-note" id="dx-g-note"></p>
    </div>`;
}

function settings() {
  const active = scenario();
  return {
    active,
    total: Number(figure.els.total.value),
    spread: Number(figure.els.spread.value) / 1000,
    mean: Number(figure.els.mean.value) / 100,
  };
}

/*
 * One simulated dataset. Each group is split evenly into a holdout and a
 * messaged half, and both counts are exact binomial draws, so a small group is
 * noisy for the reason small groups are noisy rather than by construction.
 */
function simulate(random, { active, total, spread, mean }) {
  const truth = [];
  const estimates = [];
  const errors = [];
  const sizes = [];
  for (const group of GROUPS) {
    const size = Math.max(20, Math.round(total * group.share));
    const half = Math.max(10, Math.floor(size / 2));
    const own = mean + spread * normalDraw(random);
    const treatedRate = Math.min(0.98, Math.max(0.002, active.baseline + own));
    const controlHits = binomialDraw(random, half, active.baseline);
    const treatedHits = binomialDraw(random, half, treatedRate);
    const pc = controlHits / half;
    const pt = treatedHits / half;
    truth.push(own);
    estimates.push(pt - pc);
    errors.push(Math.max(1e-4, Math.sqrt(pc * (1 - pc) / half + pt * (1 - pt) / half)));
    sizes.push(size);
  }
  return { truth, estimates, errors, sizes };
}

function squaredError(values, truth) {
  let total = 0;
  for (let j = 0; j < values.length; j += 1) total += (values[j] - truth[j]) ** 2;
  return total;
}

function draw() {
  const fitted = fitCanvas(figure.canvas, 0.58);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const { sample, fit } = figure.state;

  const padLeft = Math.min(104, Math.max(66, width * 0.2));
  const padRight = 14;
  const padTop = 16;
  const padBottom = 30;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 40) return;

  let low = 0;
  let high = 0;
  for (let j = 0; j < GROUPS.length; j += 1) {
    low = Math.min(low, sample.estimates[j] - 2 * sample.errors[j], sample.truth[j]);
    high = Math.max(high, sample.estimates[j] + 2 * sample.errors[j], sample.truth[j]);
  }
  const margin = (high - low) * 0.08 || 0.002;
  low -= margin;
  high += margin;
  const xOf = (value) => padLeft + ((value - low) / (high - low)) * plotWidth;
  const rowHeight = plotHeight / GROUPS.length;

  // Zero, and the common uplift the model settled on.
  dashedLine(ctx, [xOf(0), padTop], [xOf(0), padTop + plotHeight], ink.rule, 1.2);
  label(ctx, 'no effect', xOf(0) + 3, padTop + 1, ink.inkSoft, { size: 9, baseline: 'top' });
  if (fit.mu >= low && fit.mu <= high) {
    dashedLine(ctx, [xOf(fit.mu), padTop], [xOf(fit.mu), padTop + plotHeight], ink.treated, 1.2);
    label(ctx, 'common', xOf(fit.mu) + 3, padTop + plotHeight - 2, ink.treated,
      { size: 9, baseline: 'bottom' });
  }

  GROUPS.forEach((group, j) => {
    const centre = padTop + rowHeight * (j + 0.5);
    const aloneY = centre - rowHeight * 0.2;
    const sharedY = centre + rowHeight * 0.2;

    label(ctx, group.name, padLeft - 8, centre - 5, ink.ink,
      { align: 'right', size: 11, bold: true });
    label(ctx, `${count(sample.sizes[j])} people`, padLeft - 8, centre + 7, ink.inkSoft,
      { align: 'right', size: 9 });

    // Fitted alone: a hollow marker with a wide interval.
    const aloneLow = sample.estimates[j] - 1.96 * sample.errors[j];
    const aloneHigh = sample.estimates[j] + 1.96 * sample.errors[j];
    ctx.strokeStyle = ink.inkSoft;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(xOf(aloneLow), aloneY);
    ctx.lineTo(xOf(aloneHigh), aloneY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(xOf(sample.estimates[j]), aloneY, 3.6, 0, 2 * Math.PI);
    ctx.fillStyle = ink.panel;
    ctx.fill();
    ctx.stroke();

    // Strength shared: a solid marker with a narrower interval.
    const sharedLow = fit.pooled[j] - 1.96 * fit.pooledSe[j];
    const sharedHigh = fit.pooled[j] + 1.96 * fit.pooledSe[j];
    ctx.strokeStyle = ink.treated;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xOf(sharedLow), sharedY);
    ctx.lineTo(xOf(sharedHigh), sharedY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(xOf(fit.pooled[j]), sharedY, 3.8, 0, 2 * Math.PI);
    ctx.fillStyle = ink.treated;
    ctx.fill();

    // The truth, as a cross spanning the row.
    const truthX = xOf(sample.truth[j]);
    ctx.strokeStyle = ink.truth;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(truthX, centre - rowHeight * 0.33);
    ctx.lineTo(truthX, centre + rowHeight * 0.33);
    ctx.stroke();
  });

  const span = high - low;
  const stepChoices = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05];
  const tickStep = stepChoices.find((s) => span / s <= 7) || 0.1;
  for (let value = Math.ceil(low / tickStep) * tickStep; value <= high; value += tickStep) {
    const rounded = Math.round(value / tickStep) * tickStep;
    label(ctx, (rounded * 100).toFixed(tickStep < 0.002 ? 2 : 1), xOf(rounded),
      padTop + plotHeight + 5, ink.inkSoft, { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'uplift in percentage points', padLeft + plotWidth / 2, height - 1, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });
}

function recompute({ newSample = true } = {}) {
  const config = settings();
  figure.els.spreadOut.textContent = points(config.spread, 1);
  figure.els.totalOut.textContent = count(config.total);
  figure.els.meanOut.textContent = points(config.mean, 1);

  if (newSample) figure.seed += 1;
  const display = rng(figure.seed);
  const sample = simulate(display, config);
  const fit = hierarchicalFit(sample.estimates, sample.errors);
  figure.state = { sample, fit };

  // The tally, over a few hundred fresh datasets at the same settings.
  const tallyRandom = rng(figure.seed * 7919 + 13);
  let wins = 0;
  let aloneTotal = 0;
  let sharedTotal = 0;
  for (let run = 0; run < TALLY_RUNS; run += 1) {
    const other = simulate(tallyRandom, config);
    const otherFit = hierarchicalFit(other.estimates, other.errors);
    const alone = squaredError(other.estimates, other.truth);
    const shared = squaredError(otherFit.pooled, other.truth);
    aloneTotal += alone;
    sharedTotal += shared;
    if (shared < alone) wins += 1;
  }

  figure.els.tau.textContent = points(fit.tau, 2);
  figure.els.wins.textContent = `${Math.round((wins / TALLY_RUNS) * 100)}% of runs`;
  figure.els.alone.textContent = points(Math.sqrt(aloneTotal / (TALLY_RUNS * GROUPS.length)), 2);
  figure.els.shared.textContent = points(Math.sqrt(sharedTotal / (TALLY_RUNS * GROUPS.length)), 2);

  const smallest = GROUPS.length - 1;
  const borrowed = 1 - shrinkageWeight(sample.errors[smallest], fit.tau);
  figure.els.note.textContent = `The model put the spread between groups at `
    + `${points(fit.tau, 2)} against a true ${points(config.spread, 1)}, and on that basis the `
    + `smallest group takes ${Math.round(borrowed * 100)}% of its answer from the other five. `
    + `Across ${TALLY_RUNS} fresh samples at these settings, sharing strength lands closer to the `
    + `truth in ${Math.round((wins / TALLY_RUNS) * 100)}% of them. Nobody told it how much to `
    + `borrow, and it does not need telling, which is the reason to fit it this way instead of `
    + `choosing between pooling everything and pooling nothing.`;

  draw();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-segments-canvas'),
    seed: 20261215,
    state: null,
    els: {
      spread: byId('dx-g-spread'),
      total: byId('dx-g-total'),
      mean: byId('dx-g-mean'),
      newSample: byId('dx-g-new'),
      spreadOut: byId('dx-g-spread-out'),
      totalOut: byId('dx-g-total-out'),
      meanOut: byId('dx-g-mean-out'),
      tau: byId('dx-g-tau'),
      wins: byId('dx-g-wins'),
      alone: byId('dx-g-alone'),
      shared: byId('dx-g-shared'),
      note: byId('dx-g-note'),
    },
  };


  for (const control of ['spread', 'total', 'mean']) {
    figure.els[control].addEventListener('input', () => recompute({ newSample: false }));
  }
  figure.els.newSample.addEventListener('click', () => recompute({ newSample: true }));
  onResize(() => { if (figure.state) draw(); });

  onScenario(() => recompute({ newSample: false }));
  drawWhenStyled(() => { if (figure.state) draw(); });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = document.getElementById('dx-segments-mount');
if (host) mount(host);
