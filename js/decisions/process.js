/*
 * Section 7: the question a binary outcome cannot answer.
 *
 * Everything before this treats a response as a coin flip, which throws away
 * when people responded. This section spends that information on one concrete
 * decision: whether leaving the offer open longer is worth anything.
 *
 * The control that matters is the wait. Hold the response rate at the window
 * you measured fixed and vary how long people take to decide, and you get a
 * family of populations that are identical to every earlier section on this
 * page and that give completely different answers about a longer window. No
 * amount of extra sample fixes that, because the missing information is not
 * sample, it is the clock.
 *
 * The extrapolation only ever holds inside the model's assumptions, so the
 * reminder toggle shows it breaking. The likelihood here is tractable and the
 * model is fitted directly.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label } from './draw.js';
import { onScenario, scenario, money, count, percent, points } from './scenario.js';
import { rng } from './stats.js';
import {
  raceResponseRate, raceDensity, raceMedianWait, simulateRace, fitRace,
} from './race.js';

const SAMPLE = 9000;
/*
 * A reminder with the extension lifts the rate of acting by this much. The
 * figure is arbitrary and is labelled as such on the page. Its job is to be a
 * change the fitted model had no way of knowing about.
 */
const REMINDER_LIFT = 1.8;

let figure = null;

function markup() {
  return `
    <div class="dx-plot">
      <p class="dx-note" id="dx-pr-unavailable" hidden></p>
      <div id="dx-pr-body">
        <canvas id="dx-pr-times" class="dx-canvas"
                role="img" aria-label="When responses arrived during the window that was watched, with the fitted model over the top"></canvas>
        <div class="dx-legend">
          <span><i class="dx-swatch is-control-soft"></i>When responses actually arrived</span>
          <span><i class="dx-swatch is-treated"></i>The fitted process</span>
        </div>
        <canvas id="dx-pr-window" class="dx-canvas"
                role="img" aria-label="Response rate against how long the offer stays open, comparing what the fitted model predicts with the truth"></canvas>
        <div class="dx-legend">
          <span><i class="dx-swatch is-treated"></i>The fitted prediction</span>
          <span><i class="dx-swatch is-truth"></i>The truth</span>
          <span><i class="dx-swatch is-warn"></i>Past what you watched</span>
        </div>
        <div class="dx-controls">
          <label class="dx-control">
            <span>How long people take to decide <output id="dx-pr-wait-out"></output></span>
            <input type="range" id="dx-pr-wait" min="0.5" max="14" step="0.25" value="1.1" />
          </label>
          <label class="dx-control">
            <span>Response rate when you stopped watching <output id="dx-pr-rate-out"></output></span>
            <input type="range" id="dx-pr-rate" min="2" max="35" step="0.5" value="13.4" />
          </label>
          <label class="dx-control">
            <span>Weeks you watched <output id="dx-pr-window-out"></output></span>
            <input type="range" id="dx-pr-window" min="2" max="16" step="1" value="8" />
          </label>
          <label class="dx-control">
            <span>Weeks you are considering <output id="dx-pr-extend-out"></output></span>
            <input type="range" id="dx-pr-extend" min="4" max="40" step="1" value="20" />
          </label>
          <label class="dx-toggle">
            <input type="checkbox" id="dx-pr-reminder" />
            A reminder goes out with the extension
          </label>
        </div>
        <dl class="dx-stats">
          <div class="dx-stat">
            <dt>Median wait, fitted</dt>
            <dd id="dx-pr-median">&mdash;</dd>
          </div>
          <div class="dx-stat is-treated">
            <dt>Predicted, longer window</dt>
            <dd id="dx-pr-predicted">&mdash;</dd>
          </div>
          <div class="dx-stat">
            <dt>Truth, longer window</dt>
            <dd id="dx-pr-truth">&mdash;</dd>
          </div>
          <div class="dx-stat is-good">
            <dt>Value of waiting</dt>
            <dd id="dx-pr-value">&mdash;</dd>
          </div>
        </dl>
        <p class="dx-note" id="dx-pr-note"></p>
      </div>
    </div>`;
}

/*
 * The world the reader has set.
 *
 * The response rate at the measured window is held to whatever the reader asked
 * for, and the wait is varied underneath it. That is what makes every world on
 * this slider indistinguishable to a binary test. A rate can only be reached so
 * slowly before it cannot be reached at all, so the wait is capped at the point
 * where everybody who ever acts would have to act.
 */
function world() {
  const rate = Number(figure.els.rate.value) / 100;
  const observed = Number(figure.els.window.value);
  const longestWait = (Math.log(2) * observed) / -Math.log(1 - rate);
  const wait = Math.min(Number(figure.els.wait.value), longestWait * 0.985);
  const sum = Math.log(2) / wait;
  const share = rate / (1 - Math.exp(-sum * observed));
  const lambda = share * sum;
  return {
    rate,
    observed,
    wait,
    longestWait,
    lambda,
    mu: Math.max(0, sum - lambda),
    extended: Number(figure.els.extend.value),
    reminder: figure.els.reminder.checked,
    active: scenario(),
  };
}

/** Refit only when the world changed, since the fit is the expensive part. */
function refit(state) {
  const key = `${state.lambda.toFixed(6)}|${state.mu.toFixed(6)}|${state.observed}`;
  if (figure.cache && figure.cache.key === key) return figure.cache.fit;
  const data = simulateRace(rng(20261216), {
    n: SAMPLE, lambda: state.lambda, mu: state.mu, window: state.observed,
  });
  const fit = fitRace(data);
  figure.cache = { key, fit, data };
  return fit;
}

function drawTimes() {
  const fitted = fitCanvas(figure.els.times, 0.3);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const state = world();
  const fit = refit(state);
  const data = figure.cache.data;

  const padLeft = 38;
  const padRight = 14;
  const padTop = 12;
  const padBottom = 26;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 24) return;

  const bins = 36;
  const counts = new Array(bins).fill(0);
  for (const time of data.times) {
    counts[Math.min(bins - 1, Math.floor((time / state.observed) * bins))] += 1;
  }
  const peak = Math.max(1, ...counts);
  const xOf = (t) => padLeft + (t / state.observed) * plotWidth;

  counts.forEach((n, i) => {
    const left = xOf((i / bins) * state.observed);
    const right = xOf(((i + 1) / bins) * state.observed);
    const top = padTop + plotHeight - (n / peak) * plotHeight;
    ctx.fillStyle = ink.controlSoft;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(left, top, Math.max(1, right - left - 1), padTop + plotHeight - top);
    ctx.globalAlpha = 1;
  });

  // The fitted density, scaled to the same bin counts so the two are comparable.
  const perBin = (state.observed / bins) * SAMPLE;
  ctx.beginPath();
  for (let i = 0; i <= 160; i += 1) {
    const t = (i / 160) * state.observed;
    const expected = raceDensity(t, fit.lambda, fit.mu) * perBin;
    const x = xOf(t);
    const y = padTop + plotHeight - (expected / peak) * plotHeight;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = ink.treated;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = ink.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padLeft, padTop + plotHeight + 0.5);
  ctx.lineTo(padLeft + plotWidth, padTop + plotHeight + 0.5);
  ctx.stroke();
  for (let w = 0; w <= state.observed; w += Math.max(1, Math.round(state.observed / 8))) {
    label(ctx, String(w), xOf(w), padTop + plotHeight + 5, ink.inkSoft,
      { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'weeks after it went out', padLeft + plotWidth / 2, height - 1, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });
  label(ctx, 'when responses arrived', padLeft, padTop - 2, ink.inkSoft,
    { size: 10, baseline: 'bottom' });
}

function drawWindow() {
  const fitted = fitCanvas(figure.els.windowCanvas, 0.34);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const state = world();
  const fit = refit(state);

  const padLeft = 38;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 28;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 30) return;

  const maxWeeks = 40;
  const trueLambda = state.reminder ? state.lambda * REMINDER_LIFT : state.lambda;
  const ceiling = Math.max(
    raceResponseRate(trueLambda, state.mu, maxWeeks),
    raceResponseRate(fit.lambda, fit.mu, maxWeeks),
  ) * 1.12;
  const xOf = (w) => padLeft + (w / maxWeeks) * plotWidth;
  const yOf = (r) => padTop + plotHeight - (r / ceiling) * plotHeight;

  // Everything past the window you watched is extrapolation, so it is marked.
  ctx.fillStyle = ink.warn;
  ctx.globalAlpha = 0.07;
  ctx.fillRect(xOf(state.observed), padTop, plotWidth - (xOf(state.observed) - padLeft), plotHeight);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const value = (ceiling * i) / 4;
    const y = Math.round(yOf(value)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotWidth, y);
    ctx.stroke();
    label(ctx, `${(value * 100).toFixed(0)}%`, padLeft - 6, y, ink.inkSoft,
      { align: 'right', size: 10 });
  }

  const curve = (lambda, mu, colour, dashed) => {
    ctx.beginPath();
    for (let i = 0; i <= 160; i += 1) {
      const w = (i / 160) * maxWeeks;
      const x = xOf(w);
      const y = yOf(raceResponseRate(lambda, mu, w));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.2;
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  curve(trueLambda, state.mu, ink.truth, false);
  curve(fit.lambda, fit.mu, ink.treated, true);

  dashedLine(ctx, [xOf(state.observed), padTop], [xOf(state.observed), padTop + plotHeight],
    ink.inkSoft, 1.2);
  label(ctx, 'you stopped here', xOf(state.observed) - 5, padTop + 2, ink.inkSoft,
    { size: 10, align: 'right', baseline: 'top' });

  for (const [lambda, mu, colour] of [[trueLambda, state.mu, ink.truth],
    [fit.lambda, fit.mu, ink.treated]]) {
    ctx.beginPath();
    ctx.arc(xOf(state.extended), yOf(raceResponseRate(lambda, mu, state.extended)), 4, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.fill();
  }

  for (let w = 0; w <= maxWeeks; w += 8) {
    label(ctx, String(w), xOf(w), padTop + plotHeight + 5, ink.inkSoft,
      { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'weeks the offer stays open', padLeft + plotWidth / 2, height - 1, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });
}

function readouts() {
  const state = world();
  const fit = refit(state);
  const trueLambda = state.reminder ? state.lambda * REMINDER_LIFT : state.lambda;

  const predicted = raceResponseRate(fit.lambda, fit.mu, state.extended);
  const truth = raceResponseRate(trueLambda, state.mu, state.extended);
  const gained = Math.max(0, predicted - state.rate);
  const worth = gained * state.active.valuePerResponse * state.active.eligible;

  figure.els.waitOut.textContent = `${state.wait.toFixed(1)} weeks`;
  figure.els.rateOut.textContent = percent(state.rate, 1);
  figure.els.windowOut.textContent = `${state.observed}`;
  figure.els.extendOut.textContent = `${state.extended}`;
  figure.els.median.textContent = `${raceMedianWait(fit.lambda, fit.mu).toFixed(1)} weeks`;
  figure.els.predicted.textContent = percent(predicted, 1);
  figure.els.truth.textContent = percent(truth, 1);
  figure.els.value.textContent = money(worth);

  const miss = truth - predicted;
  if (state.reminder) {
    figure.els.note.textContent = `The reminder lifts the rate of acting, which the fitted model `
      + `had no way of knowing about, so it predicts ${percent(predicted, 1)} where the truth is `
      + `${percent(truth, 1)}, short by ${points(miss, 1)}. A model that extrapolates is only ever `
      + `extrapolating inside its own assumptions. Change the thing it did not measure and it is `
      + `wrong, quietly and confidently, which is the failure worth knowing about before you rely `
      + `on one.`;
  } else if (gained < 0.002) {
    figure.els.note.textContent = `These people make their minds up in about `
      + `${state.wait.toFixed(1)} weeks, so by the time you stopped watching almost everyone who `
      + `was ever going to respond already had. Leaving it open to ${state.extended} weeks buys `
      + `${points(gained, 2)}, worth ${money(worth)}. A binary response rate carries none of that, and it `
      + `is the difference between running another campaign and simply waiting.`;
  } else {
    figure.els.note.textContent = `These people take about ${state.wait.toFixed(1)} weeks to make `
      + `their minds up, so when you stopped watching plenty of them were still deciding. Leaving `
      + `it open to ${state.extended} weeks buys another ${points(gained, 2)}, worth `
      + `${money(worth)} across the ${count(state.active.eligible)} ${state.active.people}. `
      + `Every earlier section on this page would have reported the same `
      + `${percent(state.rate, 1)} and had nothing to say about it.`;
  }
}

function update() {
  const active = scenario();
  const usable = active.hasTiming !== false;
  figure.els.body.hidden = !usable;
  figure.els.unavailable.hidden = usable;
  if (!usable) {
    figure.els.unavailable.textContent = `This section needs to know when each response arrived, `
      + `and the ${active.key} scenario does not have that: a ewe is scanned once, at the end, so `
      + `there is no clock to read. Switch to any of the other four to see it. The limitation is `
      + `worth stating plainly, because a process model cannot recover timing `
      + `that was never recorded.`;
    return;
  }
  readouts();
  drawTimes();
  drawWindow();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    cache: null,
    els: {
      body: byId('dx-pr-body'),
      unavailable: byId('dx-pr-unavailable'),
      times: byId('dx-pr-times'),
      windowCanvas: byId('dx-pr-window'),
      wait: byId('dx-pr-wait'),
      rate: byId('dx-pr-rate'),
      window: byId('dx-pr-window'),
      extend: byId('dx-pr-extend'),
      reminder: byId('dx-pr-reminder'),
      waitOut: byId('dx-pr-wait-out'),
      rateOut: byId('dx-pr-rate-out'),
      windowOut: byId('dx-pr-window-out'),
      extendOut: byId('dx-pr-extend-out'),
      median: byId('dx-pr-median'),
      predicted: byId('dx-pr-predicted'),
      truth: byId('dx-pr-truth'),
      value: byId('dx-pr-value'),
      note: byId('dx-pr-note'),
    },
  };

  for (const control of ['wait', 'rate', 'window', 'extend']) {
    figure.els[control].addEventListener('input', update);
  }
  figure.els.reminder.addEventListener('change', update);
  onResize(() => {
    drawTimes();
    drawWindow();
  });

  onScenario(update);
  drawWhenStyled(() => {
    drawTimes();
    drawWindow();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = typeof document === 'undefined' ? null : document.getElementById('dx-process-mount');
if (host) mount(host);
