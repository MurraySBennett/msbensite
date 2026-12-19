/*
 * Section 3: the uplift posterior, updating as results arrive.
 *
 * The holdout is fixed at 30% here rather than exposed again, because section 2
 * is where that choice is made and repeating the control would invite a reader
 * to set one thing in two places. Results arrive in chunks on a timer, and each
 * chunk is an exact binomial draw for each arm rather than a scaled-up single
 * draw, so the wobble in the curve is the wobble a real trickle of results
 * would have.
 *
 * The summary is published to section 6 through onSummary, so the handover
 * panel quotes the experiment the reader has actually run rather than a
 * separate one that would disagree with it.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label, stillness } from './draw.js';
import { onScenario, scenario, breakEven, money, count, points, percent } from './scenario.js';
import {
  rng, binomialDraw, allocate, upliftPosterior, probabilityAbove, posteriorMean,
  credibleInterval, expectedLoss,
} from './stats.js';

const HOLDOUT = 0.3;
const CHUNKS = 40;
const TICK_MS = 140;

let figure = null;
const summaryListeners = new Set();

/** Subscribe to this experiment's current summary. Section 6 uses it. */
export function onSummary(listener) {
  summaryListeners.add(listener);
  if (figure && figure.summary) listener(figure.summary);
  return () => summaryListeners.delete(listener);
}

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-posterior-canvas" class="dx-canvas"
              role="img" aria-label="The posterior distribution for the uplift, with the break-even threshold marked"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-good"></i>Uplifts that pay for the change</span>
        <span><i class="dx-swatch is-warn"></i>Uplifts that do not</span>
        <span><i class="dx-swatch is-truth"></i>The true uplift you set</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>True uplift <output id="dx-p-uplift-out"></output></span>
          <input type="range" id="dx-p-uplift" min="-0.5" max="3" step="0.05" value="0.6" />
        </label>
        <label class="dx-control">
          <span>People in the test <output id="dx-p-total-out"></output></span>
          <input type="range" id="dx-p-total" min="4000" max="80000" step="2000" value="20000" />
        </label>
        <div class="dx-buttons">
          <button type="button" class="dx-button" id="dx-p-play">Play</button>
          <button type="button" class="dx-button" id="dx-p-step">One more week</button>
          <button type="button" class="dx-button" id="dx-p-reset">Start again</button>
        </div>
      </div>
      <p class="dx-note" id="dx-p-progress"></p>
      <dl class="dx-stats">
        <div class="dx-stat">
          <dt>Uplift, best estimate</dt>
          <dd id="dx-p-mean">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>95% interval</dt>
          <dd id="dx-p-interval">&mdash;</dd>
        </div>
        <div class="dx-stat is-treated">
          <dt>Chance it beats control</dt>
          <dd id="dx-p-beats">&mdash;</dd>
        </div>
        <div class="dx-stat is-good">
          <dt>Chance it pays for itself</dt>
          <dd id="dx-p-pays">&mdash;</dd>
        </div>
        <div class="dx-stat is-warn">
          <dt>Expected loss, roll out</dt>
          <dd id="dx-p-loss-roll">&mdash;</dd>
        </div>
        <div class="dx-stat is-warn">
          <dt>Expected loss, hold</dt>
          <dd id="dx-p-loss-hold">&mdash;</dd>
        </div>
      </dl>
    </div>`;
}

function design() {
  const active = scenario();
  const total = Number(figure.els.total.value);
  const uplift = Number(figure.els.uplift.value) / 100;
  return { active, total, uplift, ...allocate(total, HOLDOUT) };
}

/** Add one week's worth of results to each arm. */
function arrive() {
  const current = design();
  const perChunkControl = Math.round(current.control / CHUNKS);
  const perChunkTreated = Math.round(current.treated / CHUNKS);
  const remainingControl = Math.max(0, current.control - figure.seen.control);
  const remainingTreated = Math.max(0, current.treated - figure.seen.treated);
  if (remainingControl === 0 && remainingTreated === 0) return false;

  const addControl = Math.min(remainingControl, perChunkControl);
  const addTreated = Math.min(remainingTreated, perChunkTreated);
  const treatedRate = Math.min(0.999, Math.max(0.001, current.active.baseline + current.uplift));

  figure.seen.control += addControl;
  figure.seen.treated += addTreated;
  figure.hits.control += binomialDraw(figure.random, addControl, current.active.baseline);
  figure.hits.treated += binomialDraw(figure.random, addTreated, treatedRate);
  figure.week += 1;
  return true;
}

function summarise() {
  const current = design();
  const threshold = breakEven(current.active);
  if (figure.seen.control < 1 || figure.seen.treated < 1) {
    figure.summary = null;
    return null;
  }
  const post = upliftPosterior(figure.hits.control, figure.seen.control,
    figure.hits.treated, figure.seen.treated);
  const interval = credibleInterval(post, 0.95);
  const loss = expectedLoss(post, threshold, current.active.valuePerResponse, current.active.eligible);
  figure.summary = {
    scenario: current.active,
    threshold,
    total: current.total,
    seen: { ...figure.seen },
    hits: { ...figure.hits },
    week: figure.week,
    weeks: CHUNKS,
    post,
    mean: posteriorMean(post),
    interval,
    beatsControl: probabilityAbove(post, 0),
    paysForItself: probabilityAbove(post, threshold),
    loss,
    trueUplift: current.uplift,
  };
  for (const listener of summaryListeners) listener(figure.summary);
  return figure.summary;
}

/*
 * The window the posterior is drawn in, fixed at reset from the opening weeks.
 * Wide enough to hold both zero and the break-even line whatever the data does,
 * so those two references never fall off the edge.
 */
function viewFor(summary) {
  if (!summary) return { low: -0.01, high: 0.02 };
  const opening = credibleInterval(summary.post, 0.995);
  const low = Math.min(-0.002, opening.low, summary.threshold - 0.002);
  const high = Math.max(0.004, opening.high, summary.threshold + 0.002);
  return { low, high };
}

function draw() {
  const fitted = fitCanvas(figure.canvas, 0.44);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const summary = figure.summary;

  const padLeft = 14;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 32;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 30) return;

  if (!summary) {
    label(ctx, 'Waiting for the first results', width / 2, height / 2, ink.inkSoft,
      { align: 'center', size: 12 });
    return;
  }

  const { post, threshold } = summary;
  /*
   * The view is fixed for the whole run, set once from the opening weeks, so
   * the curve visibly narrows into it as results arrive. An earlier version
   * recomputed the range every frame from the posterior's own tails, which
   * rescaled the axis on every tick and made a narrowing posterior look like a
   * curve of constant width wandering about.
   */
  const viewLow = figure.view.low;
  const viewHigh = figure.view.high;
  const xOf = (value) => padLeft + ((value - viewLow) / (viewHigh - viewLow)) * plotWidth;

  let peak = 0;
  for (const m of post.mass) if (m > peak) peak = m;
  const yOf = (m) => padTop + plotHeight - (m / peak) * plotHeight;

  // The density, split at the break-even line so the two regions are the two
  // outcomes rather than decoration.
  const fill = (from, to, colour, alpha) => {
    ctx.beginPath();
    ctx.moveTo(xOf(from), padTop + plotHeight);
    for (let k = 0; k < post.grid.length; k += 1) {
      if (post.grid[k] < from || post.grid[k] > to) continue;
      ctx.lineTo(xOf(post.grid[k]), yOf(post.mass[k]));
    }
    ctx.lineTo(xOf(to), padTop + plotHeight);
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.globalAlpha = 1;
  };
  fill(viewLow, threshold, ink.warn, 0.26);
  fill(threshold, viewHigh, ink.good, 0.26);

  ctx.beginPath();
  let started = false;
  for (let k = 0; k < post.grid.length; k += 1) {
    const x = xOf(post.grid[k]);
    if (x < padLeft - 2 || x > padLeft + plotWidth + 2) continue;
    const y = yOf(post.mass[k]);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = ink.treated;
  ctx.lineWidth = 2;
  ctx.stroke();

  // The baseline, the break-even line and the truth.
  ctx.strokeStyle = ink.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padLeft, padTop + plotHeight + 0.5);
  ctx.lineTo(padLeft + plotWidth, padTop + plotHeight + 0.5);
  ctx.stroke();

  dashedLine(ctx, [xOf(threshold), padTop], [xOf(threshold), padTop + plotHeight], ink.warn, 1.5);
  label(ctx, 'break even', xOf(threshold) + 4, padTop + 2, ink.warn,
    { size: 10, baseline: 'top', bold: true });

  if (!figure.els.hideTruth) {
    const truth = summary.trueUplift;
    if (truth >= viewLow && truth <= viewHigh) {
      dashedLine(ctx, [xOf(truth), padTop], [xOf(truth), padTop + plotHeight], ink.truth, 1);
      label(ctx, 'truth', xOf(truth) + 4, padTop + plotHeight - 4, ink.truth,
        { size: 10, baseline: 'bottom' });
    }
  }

  // The interval, drawn as a bar under the curve.
  const barY = padTop + plotHeight + 10;
  ctx.strokeStyle = ink.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xOf(summary.interval.low), barY);
  ctx.lineTo(xOf(summary.interval.high), barY);
  ctx.stroke();
  for (const edge of [summary.interval.low, summary.interval.high]) {
    ctx.beginPath();
    ctx.moveTo(xOf(edge), barY - 4);
    ctx.lineTo(xOf(edge), barY + 4);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(xOf(summary.mean), barY, 3.5, 0, 2 * Math.PI);
  ctx.fillStyle = ink.treated;
  ctx.fill();

  // An axis in percentage points, which is the unit everything else quotes.
  const span = viewHigh - viewLow;
  const stepChoices = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02];
  const tickStep = stepChoices.find((s) => span / s <= 8) || 0.05;
  for (let value = Math.ceil(viewLow / tickStep) * tickStep; value <= viewHigh; value += tickStep) {
    const rounded = Math.round(value / tickStep) * tickStep;
    label(ctx, (rounded * 100).toFixed(tickStep < 0.002 ? 2 : 1), xOf(rounded), height - 12,
      ink.inkSoft, { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'uplift in percentage points', padLeft + plotWidth / 2, height - 1, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });
}

function readouts() {
  const current = design();
  figure.els.upliftOut.textContent = points(current.uplift, 2);
  figure.els.totalOut.textContent = count(current.total);

  const summary = figure.summary;
  if (!summary) {
    for (const key of ['mean', 'interval', 'beats', 'pays', 'lossRoll', 'lossHold']) {
      figure.els[key].textContent = '—';
    }
    figure.els.progress.textContent = 'No results yet.';
    return;
  }

  figure.els.mean.textContent = points(summary.mean, 2);
  figure.els.interval.textContent = `${(summary.interval.low * 100).toFixed(2)} to ${(summary.interval.high * 100).toFixed(2)}`;
  figure.els.beats.textContent = percent(summary.beatsControl, 1);
  figure.els.pays.textContent = percent(summary.paysForItself, 1);
  figure.els.lossRoll.textContent = money(summary.loss.rolloutDollars);
  figure.els.lossHold.textContent = money(summary.loss.holdDollars);
  figure.els.progress.textContent = `Week ${summary.week} of ${CHUNKS}. `
    + `${count(summary.hits.treated)} responses from ${count(summary.seen.treated)} messaged, `
    + `${count(summary.hits.control)} from ${count(summary.seen.control)} held back. `
    + `The break-even uplift for this scenario is ${points(summary.threshold, 2)}.`;
}

function tick() {
  const more = arrive();
  summarise();
  readouts();
  draw();
  if (!more) setPlaying(false);
}

function setPlaying(playing) {
  figure.playing = playing;
  figure.els.play.textContent = playing ? 'Pause' : 'Play';
  const finished = figure.seen.control >= design().control;
  figure.els.play.disabled = finished && !playing;
  if (figure.timer) {
    clearInterval(figure.timer);
    figure.timer = null;
  }
  if (playing) figure.timer = setInterval(tick, TICK_MS);
}

/*
 * Nothing plays on its own. The opening weeks are computed so the figure has
 * something to show, and it then waits for the reader to press play.
 */
function reset() {
  setPlaying(false);
  figure.seen = { control: 0, treated: 0 };
  figure.hits = { control: 0, treated: 0 };
  figure.week = 0;
  figure.random = rng(20261215);
  figure.els.play.disabled = false;
  /*
   * Open on a few weeks of results rather than one. A single week at these
   * sample sizes gives a posterior several points wide, which is honest and
   * makes a poor first frame: the axis it needs is so wide that the break-even
   * line sits in the corner and the shape tells a reader nothing.
   */
  for (let i = 0; i < 3; i += 1) arrive();
  summarise();
  figure.view = viewFor(figure.summary);
  if (stillness()) {
    /*
     * A reader who has asked for less motion gets the finished experiment
     * rather than a play button that animates for six seconds. Everyone else
     * gets the opening weeks and decides for themselves whether to watch it.
     */
    while (arrive());
    summarise();
  }
  readouts();
  draw();
  // Recompute the button's label and disabled state against whatever the
  // reset just produced, rather than leaving it as it was found.
  setPlaying(false);
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-posterior-canvas'),
    seen: { control: 0, treated: 0 },
    hits: { control: 0, treated: 0 },
    week: 0,
    random: rng(20261215),
    playing: false,
    timer: null,
    summary: null,
    view: { low: -0.01, high: 0.02 },
    els: {
      uplift: byId('dx-p-uplift'),
      total: byId('dx-p-total'),
      play: byId('dx-p-play'),
      step: byId('dx-p-step'),
      resetButton: byId('dx-p-reset'),
      upliftOut: byId('dx-p-uplift-out'),
      totalOut: byId('dx-p-total-out'),
      progress: byId('dx-p-progress'),
      mean: byId('dx-p-mean'),
      interval: byId('dx-p-interval'),
      beats: byId('dx-p-beats'),
      pays: byId('dx-p-pays'),
      lossRoll: byId('dx-p-loss-roll'),
      lossHold: byId('dx-p-loss-hold'),
      hideTruth: false,
    },
  };


  figure.els.uplift.addEventListener('input', () => reset());
  figure.els.total.addEventListener('input', () => reset());
  figure.els.play.addEventListener('click', () => setPlaying(!figure.playing));
  figure.els.step.addEventListener('click', () => {
    setPlaying(false);
    tick();
  });
  figure.els.resetButton.addEventListener('click', () => reset());
  onResize(draw);

  onScenario(() => reset());
  drawWhenStyled(draw);

}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = document.getElementById('dx-posterior-mount');
if (host) mount(host);
