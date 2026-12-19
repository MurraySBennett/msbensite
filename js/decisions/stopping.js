/*
 * Section 4: what repeated testing costs each stopping rule.
 *
 * Every experiment simulated here has a true uplift of exactly zero, so any
 * decision to roll the message out is an error and the rate of those errors is
 * the whole measurement. Both rules are given the same simulated data stream
 * and the same look schedule, which is the only way the comparison means
 * anything.
 *
 * The loss rule uses the closed-form normal expected loss rather than the grid
 * convolution. Twenty interim analyses across hundreds of experiments at
 * twenty look schedules is tens of thousands of posteriors, and the exact
 * version cannot do that while a slider moves. The engine tests record what the
 * swap costs: about 3% of the loss figure at the earliest interim look and
 * under 1% by the time the sample is in the thousands.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label } from './draw.js';
import { onScenario, scenario, breakEven, money, count, percent } from './scenario.js';
import {
  rng, binomialDraw, allocate, oneSidedPValue, normalUpliftPosterior, normalExpectedLoss,
} from './stats.js';

const SCHEDULES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20];
const RUNS_PER_TICK = 10;
/*
 * Enough experiments behind every schedule before the figure is first drawn
 * that it shows the shape rather than the noise. At twenty runs a rate of 10%
 * carries a standard error of about 7 points, and the curve came out as a
 * zigzag that argued against the paragraph beside it. Two hundred costs about
 * 75 ms once warm, which is a price worth paying once at mount.
 */
const OPENING_RUNS = 200;
const TICK_MS = 70;
const HOLDOUT = 0.5;

let figure = null;

/*
 * The tally for one look schedule, or an empty one when no batch has run yet.
 * Both draw() and readouts() can be called before the first simulation, by the
 * styled-redraw pass at mount, and an undefined row there used to throw.
 */
const EMPTY_ROW = { runs: 0, peeked: 0, lossCalled: 0, sample: 0 };
const tallyFor = (looks) => (figure.tally && figure.tally[looks]) || EMPTY_ROW;

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-stopping-canvas" class="dx-canvas"
              role="img" aria-label="The rate at which each stopping rule wrongly recommends rolling out, against how many times the results are checked"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-warn"></i>Stop when the one-sided p drops under 0.05</span>
        <span><i class="dx-swatch is-treated"></i>Stop when expected loss drops under the threshold</span>
        <span><i class="dx-swatch is-truth"></i>The 5% the test was set to</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>Times the results are checked <output id="dx-s-looks-out"></output></span>
          <input type="range" id="dx-s-looks" min="0" max="${SCHEDULES.length - 1}" step="1" value="4" />
        </label>
        <label class="dx-control">
          <span>People in the test <output id="dx-s-total-out"></output></span>
          <input type="range" id="dx-s-total" min="4000" max="60000" step="2000" value="20000" />
        </label>
        <label class="dx-control">
          <span>Loss threshold to stop at <output id="dx-s-threshold-out"></output></span>
          <input type="range" id="dx-s-threshold" min="1" max="60" step="1" value="10" />
        </label>
        <div class="dx-buttons">
          <button type="button" class="dx-button" id="dx-s-run">Run the simulation</button>
          <button type="button" class="dx-button" id="dx-s-step">Run 100 more</button>
        </div>
      </div>
      <dl class="dx-stats">
        <div class="dx-stat is-warn">
          <dt>False positives, p-value rule</dt>
          <dd id="dx-s-peek">&mdash;</dd>
        </div>
        <div class="dx-stat is-treated">
          <dt>False positives, loss rule</dt>
          <dd id="dx-s-loss">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Average sample used, loss rule</dt>
          <dd id="dx-s-sample">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Experiments simulated</dt>
          <dd id="dx-s-runs">&mdash;</dd>
        </div>
      </dl>
      <p class="dx-note" id="dx-s-note"></p>
    </div>`;
}

function settings() {
  const active = scenario();
  const total = Number(figure.els.total.value);
  const looks = SCHEDULES[Number(figure.els.looks.value)];
  // The threshold is set in thousands of dollars, which is the unit somebody
  // signing this off would actually argue about.
  const threshold = Number(figure.els.threshold.value) * 1000;
  return { active, total, looks, threshold, ...allocate(total, HOLDOUT) };
}

/*
 * One experiment under a given look schedule, with both rules applied to the
 * same arriving data. Returns whether each rule ever recommended rolling out,
 * and how much of the sample the loss rule used before it decided.
 */
function oneExperiment(random, { active, looks, control, treated, threshold }) {
  const limit = breakEven(active);
  let controlSeen = 0;
  let treatedSeen = 0;
  let controlHits = 0;
  let treatedHits = 0;
  let peeked = false;
  let lossCalled = false;
  let lossSample = control + treated;

  for (let look = 1; look <= looks; look += 1) {
    const controlTarget = Math.round(control * look / looks);
    const treatedTarget = Math.round(treated * look / looks);
    controlHits += binomialDraw(random, controlTarget - controlSeen, active.baseline);
    treatedHits += binomialDraw(random, treatedTarget - treatedSeen, active.baseline);
    controlSeen = controlTarget;
    treatedSeen = treatedTarget;
    if (controlSeen < 2 || treatedSeen < 2) continue;

    // The p-value rule, one-sided at 5%, because the decision is one-sided.
    // Testing two-sided at 5% and also requiring the treated arm to be ahead
    // would be a one-sided test at 2.5%, which comes in at 2.7% on a single
    // look and so cannot be compared against the 5% line this figure draws.
    if (!peeked && oneSidedPValue(controlHits, controlSeen, treatedHits, treatedSeen) < 0.05) {
      peeked = true;
    }

    if (!lossCalled) {
      const post = normalUpliftPosterior(controlHits, controlSeen, treatedHits, treatedSeen);
      const loss = normalExpectedLoss(post, limit, active.valuePerResponse, active.eligible);
      if (loss.rolloutDollars < threshold) {
        lossCalled = true;
        lossSample = controlSeen + treatedSeen;
      }
    }
  }
  return { peeked, lossCalled, lossSample };
}

function runBatch(runs) {
  const config = settings();
  for (let i = 0; i < runs; i += 1) {
    for (const looks of SCHEDULES) {
      const outcome = oneExperiment(figure.random, { ...config, looks });
      const row = tallyFor(looks);
      row.runs += 1;
      if (outcome.peeked) row.peeked += 1;
      if (outcome.lossCalled) row.lossCalled += 1;
      row.sample += outcome.lossSample;
    }
  }
}

function reset() {
  figure.random = rng(20261215);
  figure.tally = {};
  for (const looks of SCHEDULES) {
    figure.tally[looks] = { runs: 0, peeked: 0, lossCalled: 0, sample: 0 };
  }
}

function draw() {
  const fitted = fitCanvas(figure.canvas, 0.46);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const config = settings();

  const padLeft = 40;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 32;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 40) return;

  let ceiling = 0.1;
  for (const looks of SCHEDULES) {
    const row = tallyFor(looks);
    if (row.runs === 0) continue;
    ceiling = Math.max(ceiling, row.peeked / row.runs, row.lossCalled / row.runs);
  }
  ceiling = Math.min(1, Math.ceil(ceiling * 12) / 10);

  const xOf = (looks) => padLeft + (SCHEDULES.indexOf(looks) / (SCHEDULES.length - 1)) * plotWidth;
  const yOf = (rate) => padTop + (1 - rate / ceiling) * plotHeight;

  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  const gridStep = ceiling <= 0.2 ? 0.05 : 0.1;
  for (let value = 0; value <= ceiling + 1e-9; value += gridStep) {
    const y = Math.round(yOf(value)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotWidth, y);
    ctx.stroke();
    label(ctx, `${Math.round(value * 100)}%`, padLeft - 6, y, ink.inkSoft, { align: 'right', size: 10 });
  }
  for (const looks of SCHEDULES) {
    label(ctx, String(looks), xOf(looks), padTop + plotHeight + 6, ink.inkSoft,
      { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'times the results are checked', padLeft + plotWidth / 2, height - 2, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });

  // The level the test advertises, which only the single look keeps.
  dashedLine(ctx, [padLeft, yOf(0.05)], [padLeft + plotWidth, yOf(0.05)], ink.truth, 1.2);

  const series = [
    { pick: (row) => row.peeked / row.runs, colour: ink.warn },
    { pick: (row) => row.lossCalled / row.runs, colour: ink.treated },
  ];
  for (const { pick, colour } of series) {
    ctx.beginPath();
    let started = false;
    for (const looks of SCHEDULES) {
      const row = tallyFor(looks);
      if (row.runs === 0) continue;
      const x = xOf(looks);
      const y = yOf(pick(row));
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    for (const looks of SCHEDULES) {
      const row = tallyFor(looks);
      if (row.runs === 0) continue;
      ctx.beginPath();
      ctx.arc(xOf(looks), yOf(pick(row)), looks === config.looks ? 4.5 : 2.4, 0, 2 * Math.PI);
      ctx.fillStyle = colour;
      ctx.fill();
    }
  }

  const here = xOf(config.looks);
  dashedLine(ctx, [here, padTop], [here, padTop + plotHeight], ink.inkSoft, 1);
}

function readouts() {
  const config = settings();
  figure.els.looksOut.textContent = config.looks === 1 ? 'once, at the end' : `${config.looks} times`;
  figure.els.totalOut.textContent = count(config.total);
  figure.els.thresholdOut.textContent = money(config.threshold);

  const row = tallyFor(config.looks);
  if (row.runs === 0) {
    for (const key of ['peek', 'loss', 'sample', 'runs']) figure.els[key].textContent = '—';
    return;
  }
  figure.els.peek.textContent = percent(row.peeked / row.runs, 1);
  figure.els.loss.textContent = percent(row.lossCalled / row.runs, 1);
  figure.els.sample.textContent = count(row.sample / row.runs);
  figure.els.runs.textContent = count(row.runs);

  const single = tallyFor(1);
  const inflation = single.runs > 0
    ? (row.peeked / row.runs) / Math.max(1e-6, single.peeked / single.runs)
    : 1;
  figure.els.note.textContent = config.looks === 1
    ? `Checked once at the end, the p-value rule calls a message that does nothing a winner `
      + `${percent(row.peeked / row.runs, 1)} of the time, which is the 5% it was set to. This is `
      + `the only point on the chart where the advertised rate is the real one.`
    : `Checked ${config.looks} times, the p-value rule calls a message that does nothing a winner `
      + `${percent(row.peeked / row.runs, 1)} of the time, about ${inflation.toFixed(1)} times the `
      + `rate it advertises. The loss rule gets it wrong ${percent(row.lossCalled / row.runs, 1)} `
      + `of the time at a ${money(config.threshold)} threshold, and uses `
      + `${count(row.sample / row.runs)} of the ${count(config.total)} people on average before it `
      + `decides. Raising the threshold stops it sooner and gets it wrong more often.`;
}

function setRunning(running) {
  figure.running = running;
  figure.els.run.textContent = running ? 'Pause' : 'Keep going';
  if (figure.timer) {
    clearInterval(figure.timer);
    figure.timer = null;
  }
  if (running) {
    figure.timer = setInterval(() => {
      runBatch(RUNS_PER_TICK);
      readouts();
      draw();
    }, TICK_MS);
  }
}

/*
 * Changing the look schedule does not invalidate the tally, because every
 * schedule is simulated on every run and the slider only moves which row is in
 * focus. Changing the sample size or the threshold does invalidate it.
 */
function requeue() {
  reset();
  runBatch(OPENING_RUNS);
  readouts();
  draw();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-stopping-canvas'),
    random: rng(20261215),
    tally: {},
    running: false,
    timer: null,
    els: {
      looks: byId('dx-s-looks'),
      total: byId('dx-s-total'),
      threshold: byId('dx-s-threshold'),
      run: byId('dx-s-run'),
      step: byId('dx-s-step'),
      looksOut: byId('dx-s-looks-out'),
      totalOut: byId('dx-s-total-out'),
      thresholdOut: byId('dx-s-threshold-out'),
      peek: byId('dx-s-peek'),
      loss: byId('dx-s-loss'),
      sample: byId('dx-s-sample'),
      runs: byId('dx-s-runs'),
      note: byId('dx-s-note'),
    },
  };


  figure.els.looks.addEventListener('input', () => {
    readouts();
    draw();
  });
  figure.els.total.addEventListener('input', requeue);
  figure.els.threshold.addEventListener('input', requeue);
  figure.els.run.addEventListener('click', () => setRunning(!figure.running));
  figure.els.step.addEventListener('click', () => {
    runBatch(100);
    readouts();
    draw();
  });
  onResize(draw);

  onScenario(requeue);
  drawWhenStyled(draw);

  // Waits for the button, like the other two simulations on the page.
  figure.els.run.textContent = 'Run the simulation';
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = document.getElementById('dx-stopping-mount');
if (host) mount(host);
