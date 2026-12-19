/*
 * Section 2: how big the holdout should be.
 *
 * Two quantities against holdout size on one pair of axes. Power comes from the
 * closed form and is drawn as a line. Forgone value comes from arithmetic and
 * is drawn against the right-hand axis. The simulation runs continuously at
 * whatever design the reader has set and is drawn as a marker on the power
 * line, because the page claims the formula and the simulation agree and a
 * reader should be able to watch that happen rather than take it on trust.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label } from './draw.js';
import { onScenario, scenario, money, count, percent, points } from './scenario.js';
import { rng, allocate, power, runTrial } from './stats.js';

const FRACTIONS = [];
for (let f = 0.02; f <= 0.5001; f += 0.005) FRACTIONS.push(Math.round(f * 1000) / 1000);

const BATCH = 12;
const TICK_MS = 60;

let figure = null;

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-holdout-canvas" class="dx-canvas"
              role="img" aria-label="The chance of detecting the true uplift and the revenue forgone, both against the size of the holdout"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-treated"></i>Chance of detecting the effect</span>
        <span><i class="dx-swatch is-warn"></i>Value forgone by holding people back</span>
        <span><i class="dx-swatch is-ink"></i>Simulated experiments at your design</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>Holdout <output id="dx-h-frac-out"></output></span>
          <input type="range" id="dx-h-frac" min="2" max="50" step="1" value="30" />
        </label>
        <label class="dx-control">
          <span>People in the test <output id="dx-h-total-out"></output></span>
          <input type="range" id="dx-h-total" min="2000" max="60000" step="1000" value="20000" />
        </label>
        <label class="dx-control">
          <span>True uplift <output id="dx-h-uplift-out"></output></span>
          <input type="range" id="dx-h-uplift" min="0" max="3" step="0.1" value="1" />
        </label>
        <div class="dx-buttons">
          <button type="button" class="dx-button" id="dx-h-run">Run the simulation</button>
          <button type="button" class="dx-button" id="dx-h-step">Run 200 more</button>
        </div>
      </div>
      <dl class="dx-stats">
        <div class="dx-stat is-treated">
          <dt>Chance of detection</dt>
          <dd id="dx-h-power">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Simulated so far</dt>
          <dd id="dx-h-sim">&mdash;</dd>
        </div>
        <div class="dx-stat is-control">
          <dt>People held back</dt>
          <dd id="dx-h-held">&mdash;</dd>
        </div>
        <div class="dx-stat is-warn">
          <dt>Value forgone</dt>
          <dd id="dx-h-cost">&mdash;</dd>
        </div>
      </dl>
      <p class="dx-note" id="dx-h-note"></p>
    </div>`;
}

/** The design the reader has set, resolved into arms and prices. */
function design() {
  const active = scenario();
  const total = Number(figure.els.total.value);
  const fraction = Number(figure.els.fraction.value) / 100;
  const uplift = Number(figure.els.uplift.value) / 100;
  const arms = allocate(total, fraction);
  return { active, total, fraction, uplift, ...arms };
}

/*
 * What the holdout costs. Everybody held back is somebody who would have had
 * the message, and at the true uplift a share of them would have responded to
 * it. Nothing is forgone when the message does not pay for itself, which is why
 * this is floored at zero rather than allowed to go negative.
 */
function forgone(control, uplift, active) {
  return Math.max(0, control * (uplift * active.valuePerResponse - active.costPerMessage));
}

function draw() {
  const fitted = fitCanvas(figure.canvas, 0.46);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const current = design();

  const padLeft = 42;
  const padRight = 56;
  const padTop = 14;
  const padBottom = 30;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 40) return;

  const xOf = (fraction) => padLeft + ((fraction - 0.02) / 0.48) * plotWidth;
  const yOfPower = (value) => padTop + (1 - value) * plotHeight;

  const costs = FRACTIONS.map((f) => forgone(allocate(current.total, f).control, current.uplift, current.active));
  const costCeiling = Math.max(1, ...costs) * 1.08;
  const yOfCost = (value) => padTop + (1 - value / costCeiling) * plotHeight;

  // Gridlines and the left axis, which is a probability.
  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  for (let value = 0; value <= 1.0001; value += 0.25) {
    const y = Math.round(yOfPower(value)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotWidth, y);
    ctx.stroke();
    label(ctx, `${Math.round(value * 100)}%`, padLeft - 6, y, ink.inkSoft, { align: 'right', size: 10 });
  }
  for (const fraction of [0.1, 0.2, 0.3, 0.4, 0.5]) {
    label(ctx, `${Math.round(fraction * 100)}%`, xOf(fraction), padTop + plotHeight + 6,
      ink.inkSoft, { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'Share of the test held back', padLeft + plotWidth / 2, height - 4, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });

  // The forgone value, against the right-hand axis.
  ctx.beginPath();
  FRACTIONS.forEach((fraction, index) => {
    const x = xOf(fraction);
    const y = yOfCost(costs[index]);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(xOf(0.5), padTop + plotHeight);
  ctx.lineTo(xOf(0.02), padTop + plotHeight);
  ctx.closePath();
  ctx.fillStyle = ink.warn;
  ctx.globalAlpha = 0.1;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  FRACTIONS.forEach((fraction, index) => {
    const x = xOf(fraction);
    const y = yOfCost(costs[index]);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = ink.warn;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const share of [0, 0.5, 1]) {
    label(ctx, money(costCeiling * share), padLeft + plotWidth + 6, yOfCost(costCeiling * share),
      ink.warn, { size: 10 });
  }

  // The power curve.
  ctx.beginPath();
  FRACTIONS.forEach((fraction, index) => {
    const arms = allocate(current.total, fraction);
    const value = power({ baseline: current.active.baseline, uplift: current.uplift, ...arms });
    const x = xOf(fraction);
    const y = yOfPower(value);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = ink.treated;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Where the reader is standing, and the simulation's answer there.
  const here = xOf(current.fraction);
  dashedLine(ctx, [here, padTop], [here, padTop + plotHeight], ink.inkSoft, 1);
  const expected = power({ baseline: current.active.baseline, uplift: current.uplift,
    control: current.control, treated: current.treated });
  ctx.beginPath();
  ctx.arc(here, yOfPower(expected), 4, 0, 2 * Math.PI);
  ctx.fillStyle = ink.treated;
  ctx.fill();

  if (figure.sim.runs > 0) {
    const observed = figure.sim.detected / figure.sim.runs;
    const y = yOfPower(observed);
    // A standard-error bar on the simulated rate, because a marker without one
    // invites a reader to treat a gap of a percentage point as a disagreement.
    const se = Math.sqrt(Math.max(1e-9, observed * (1 - observed)) / figure.sim.runs);
    ctx.strokeStyle = ink.ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(here, yOfPower(Math.min(1, observed + 2 * se)));
    ctx.lineTo(here, yOfPower(Math.max(0, observed - 2 * se)));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(here - 6, y);
    ctx.lineTo(here + 6, y);
    ctx.stroke();
  }

  label(ctx, 'power', padLeft + 4, padTop + 2, ink.treated, { size: 10, baseline: 'top', bold: true });
  label(ctx, 'forgone', padLeft + plotWidth - 4, padTop + 2, ink.warn,
    { size: 10, baseline: 'top', align: 'right', bold: true });
}

function readouts() {
  const current = design();
  const expected = power({ baseline: current.active.baseline, uplift: current.uplift,
    control: current.control, treated: current.treated });
  const cost = forgone(current.control, current.uplift, current.active);

  figure.els.fracOut.textContent = percent(current.fraction, 0);
  figure.els.totalOut.textContent = count(current.total);
  figure.els.upliftOut.textContent = points(current.uplift, 1);
  figure.els.power.textContent = percent(expected, 0);
  figure.els.held.textContent = count(current.control);
  figure.els.cost.textContent = money(cost);
  figure.els.sim.textContent = figure.sim.runs === 0
    ? 'waiting'
    : `${percent(figure.sim.detected / figure.sim.runs, 0)} of ${count(figure.sim.runs)}`;

  const even = power({ baseline: current.active.baseline, uplift: current.uplift,
    ...allocate(current.total, 0.5) });
  const givenUp = even - expected;
  figure.els.note.textContent = current.uplift === 0
    ? 'With a true uplift of zero there is nothing to detect, so the line shows the rate at which '
      + 'the test cries wolf, which is the 5% it was set to whatever the holdout is. Nothing is '
      + 'forgone by holding people back from a message that does nothing.'
    : `At a ${percent(current.fraction, 0)} holdout this design finds a real uplift of `
      + `${points(current.uplift, 1)} about ${percent(expected, 0)} of the time, and holding those `
      + `${count(current.control)} ${current.active.people} back gives up about ${money(cost)}. `
      + `An even split would reach ${percent(even, 0)}, so this holdout gives up `
      + `${(givenUp * 100).toFixed(0)} points of detection to keep `
      + `${money(forgone(allocate(current.total, 0.5).control, current.uplift, current.active) - cost)} `
      + `of that revenue.`;
}

function runBatch(size) {
  const current = design();
  for (let i = 0; i < size; i += 1) {
    const trial = runTrial(figure.random, {
      baseline: current.active.baseline,
      uplift: current.uplift,
      control: current.control,
      treated: current.treated,
    });
    figure.sim.runs += 1;
    if (trial.pValue < 0.05) figure.sim.detected += 1;
  }
}

function reset() {
  figure.sim = { runs: 0, detected: 0 };
  figure.random = rng(20261215);
}

function setRunning(running) {
  figure.running = running;
  figure.els.run.textContent = running ? 'Pause' : (figure.sim.runs > 0 ? 'Keep going' : 'Run the simulation');
  if (figure.timer) {
    clearInterval(figure.timer);
    figure.timer = null;
  }
  if (running) {
    figure.timer = setInterval(() => {
      runBatch(BATCH);
      readouts();
      draw();
    }, TICK_MS);
  }
}

function changed() {
  reset();
  /*
   * Give the marker something to say immediately rather than leaving it blank
   * until the first tick, and give a reader who has asked for less motion the
   * whole answer at once, since for them no tick is coming.
   */
  // A full opening batch, since nothing is going to accumulate on its own now.
  runBatch(400);
  readouts();
  draw();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-holdout-canvas'),
    sim: { runs: 0, detected: 0 },
    random: rng(20261215),
    running: false,
    timer: null,
    els: {
      fraction: byId('dx-h-frac'),
      total: byId('dx-h-total'),
      uplift: byId('dx-h-uplift'),
      run: byId('dx-h-run'),
      step: byId('dx-h-step'),
      fracOut: byId('dx-h-frac-out'),
      totalOut: byId('dx-h-total-out'),
      upliftOut: byId('dx-h-uplift-out'),
      power: byId('dx-h-power'),
      sim: byId('dx-h-sim'),
      held: byId('dx-h-held'),
      cost: byId('dx-h-cost'),
      note: byId('dx-h-note'),
    },
  };


  for (const control of ['fraction', 'total', 'uplift']) {
    figure.els[control].addEventListener('input', changed);
  }
  figure.els.run.addEventListener('click', () => setRunning(!figure.running));
  figure.els.step.addEventListener('click', () => {
    runBatch(200);
    readouts();
    draw();
  });
  onResize(draw);

  onScenario(changed);
  drawWhenStyled(draw);

  /*
   * Nothing starts on its own. A figure that begins moving because a reader
   * scrolled past it takes the choice away from them, and on a page with three
   * of these it means several timers running against figures nobody is looking
   * at. The opening state is computed once and sits still until the button is
   * pressed.
   */
  figure.els.run.textContent = 'Run the simulation';
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = document.getElementById('dx-holdout-mount');
if (host) mount(host);
