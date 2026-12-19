/*
 * Section 6: what to do when the numbers are small.
 *
 * Two panels, because the section has two things to say and they pull in
 * opposite directions. The first is the bad news: at a few thousand units the
 * smallest effect you could reliably catch sits well above what the change
 * needs to earn, so the usual test cannot settle it. The second is that this
 * does not leave you stuck, because the decision never rested on the test in
 * the first place. Expected loss against break-even still produces a call, and
 * a call made that way is defensible in a way that "no significant difference"
 * is not.
 *
 * Shipping only the first panel would tell a small operator they are out of
 * luck, which is both discouraging and false, and would contradict every other
 * section on the page.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, dashedLine, label } from './draw.js';
import { onScenario, scenario, breakEven, money, count, points, percent } from './scenario.js';
import {
  rng, binomialDraw, allocate, power, oneSidedPValue, minimumDetectableEffect,
  clusterDesignEffect, upliftPosterior, posteriorMean, credibleInterval, expectedLoss,
  probabilityAbove,
} from './stats.js';

/*
 * The group a unit sits in when you cannot split inside it: a mob of ewes, a
 * branch, a postcode, a survey wave. Four hundred at a correlation of 0.01 is
 * a design effect near five, which is the usual order for this sort of thing
 * and is the reason comparing whole groups goes so badly.
 */
const CLUSTER_SIZE = 400;
const CLUSTER_CORRELATION = 0.01;

let figure = null;

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-small-canvas" class="dx-canvas"
              role="img" aria-label="The smallest uplift a design could reliably detect, against how many units it covers, with the break-even uplift marked"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-treated"></i>Smallest uplift you could reliably catch</span>
        <span><i class="dx-swatch is-warn"></i>The uplift that pays for the change</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>In one round, at one site <output id="dx-sm-base-out"></output></span>
          <input type="range" id="dx-sm-base" min="200" max="10000" step="100" value="2800" />
        </label>
        <label class="dx-control">
          <span>Rounds you will run <output id="dx-sm-rounds-out"></output></span>
          <input type="range" id="dx-sm-rounds" min="1" max="5" step="1" value="1" />
        </label>
        <label class="dx-control">
          <span>Sites pooling together <output id="dx-sm-sites-out"></output></span>
          <input type="range" id="dx-sm-sites" min="1" max="15" step="1" value="1" />
        </label>
        <label class="dx-toggle">
          <input type="checkbox" id="dx-sm-blocked" />
          Split inside each group, not between groups
        </label>
      </div>
      <dl class="dx-stats">
        <div class="dx-stat">
          <dt>Units the test covers</dt>
          <dd id="dx-sm-effective">&mdash;</dd>
        </div>
        <div class="dx-stat is-treated">
          <dt>Smallest detectable uplift</dt>
          <dd id="dx-sm-mde">&mdash;</dd>
        </div>
        <div class="dx-stat is-warn">
          <dt>Break-even uplift</dt>
          <dd id="dx-sm-break">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Power at break-even</dt>
          <dd id="dx-sm-power">&mdash;</dd>
        </div>
      </dl>
      <p class="dx-note" id="dx-sm-note"></p>
    </div>

    <div class="dx-handover dx-small-verdict">
      <h3>Two readings of one trial</h3>
      <p class="dx-verdict" id="dx-sm-verdict">&mdash;</p>
      <div class="dx-handover-body">
        <div>
          <h3>The significance test</h3>
          <p id="dx-sm-frequentist"></p>
        </div>
        <div>
          <h3>The loss figures</h3>
          <p id="dx-sm-bayes"></p>
        </div>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>True uplift, for this demonstration <output id="dx-sm-truth-out"></output></span>
          <input type="range" id="dx-sm-truth" min="0" max="6" step="0.1" value="3" />
        </label>
        <div class="dx-buttons">
          <button type="button" class="dx-button" id="dx-sm-again">Draw another trial</button>
        </div>
      </div>
    </div>`;
}

function settings() {
  const active = scenario();
  const perRound = Number(figure.els.base.value);
  const rounds = Number(figure.els.rounds.value);
  const sites = Number(figure.els.sites.value);
  const blocked = figure.els.blocked.checked;
  const raw = perRound * rounds * sites;
  const penalty = blocked ? 1 : clusterDesignEffect(CLUSTER_SIZE, CLUSTER_CORRELATION);
  return {
    active,
    perRound,
    rounds,
    sites,
    blocked,
    raw,
    penalty,
    effective: Math.max(4, Math.round(raw / penalty)),
    threshold: breakEven(active),
    truth: Number(figure.els.truth.value) / 100,
  };
}

const mdeAt = (baseline, units) => minimumDetectableEffect({ baseline, ...allocate(units, 0.5) });

function draw() {
  const fitted = fitCanvas(figure.canvas, 0.44);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const config = settings();

  const padLeft = 44;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 34;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  if (plotWidth < 40 || plotHeight < 40) return;

  // A log axis, because the interesting range runs from a few hundred units to
  // a few hundred thousand and a linear one would hide everything small.
  const lowN = 200;
  const highN = 600000;
  const xOf = (n) => padLeft
    + (Math.log(Math.max(lowN, Math.min(highN, n))) - Math.log(lowN))
    / (Math.log(highN) - Math.log(lowN)) * plotWidth;

  const points = [];
  for (let i = 0; i <= 90; i += 1) {
    const n = Math.exp(Math.log(lowN) + (i / 90) * (Math.log(highN) - Math.log(lowN)));
    const mde = mdeAt(config.active.baseline, Math.round(n));
    if (mde !== null) points.push([n, mde]);
  }
  const ceiling = Math.max(config.threshold * 2.2, points.length ? points[0][1] : 0.1);
  const yOf = (value) => padTop + plotHeight - (Math.min(value, ceiling) / ceiling) * plotHeight;

  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const value = (ceiling * i) / 4;
    const y = Math.round(yOf(value)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotWidth, y);
    ctx.stroke();
    label(ctx, (value * 100).toFixed(1), padLeft - 6, y, ink.inkSoft, { align: 'right', size: 10 });
  }
  for (const n of [200, 1000, 5000, 20000, 100000, 600000]) {
    label(ctx, n >= 1000 ? `${n / 1000}k` : String(n), xOf(n), padTop + plotHeight + 6,
      ink.inkSoft, { align: 'center', baseline: 'top', size: 10 });
  }
  label(ctx, 'units the test covers', padLeft + plotWidth / 2, height - 2, ink.inkSoft,
    { align: 'center', baseline: 'bottom', size: 10 });
  label(ctx, 'points', padLeft - 6, padTop - 4, ink.inkSoft,
    { align: 'right', baseline: 'bottom', size: 10 });

  // Everything under the break-even line is an uplift worth having that this
  // design would miss.
  const breakY = yOf(config.threshold);
  ctx.fillStyle = ink.warn;
  ctx.globalAlpha = 0.1;
  ctx.fillRect(padLeft, breakY, plotWidth, padTop + plotHeight - breakY);
  ctx.globalAlpha = 1;
  dashedLine(ctx, [padLeft, breakY], [padLeft + plotWidth, breakY], ink.warn, 1.5);
  label(ctx, 'pays for itself above here', padLeft + 6, breakY - 4, ink.warn,
    { size: 10, baseline: 'bottom', bold: true });

  ctx.beginPath();
  points.forEach(([n, mde], index) => {
    const x = xOf(n);
    const y = yOf(mde);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = ink.treated;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  const here = xOf(config.effective);
  const mde = mdeAt(config.active.baseline, config.effective);
  dashedLine(ctx, [here, padTop], [here, padTop + plotHeight], ink.inkSoft, 1);
  if (mde !== null) {
    ctx.beginPath();
    ctx.arc(here, yOf(mde), 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = mde <= config.threshold ? ink.good : ink.treated;
    ctx.fill();
  }
}

function readouts() {
  const config = settings();
  const mde = mdeAt(config.active.baseline, config.effective);
  figure.els.baseOut.textContent = count(config.perRound);
  figure.els.roundsOut.textContent = config.rounds === 1 ? 'one' : `${config.rounds}`;
  figure.els.sitesOut.textContent = config.sites === 1 ? 'just the one' : `${config.sites}`;
  figure.els.truthOut.textContent = points(config.truth, 1);
  figure.els.effective.textContent = count(config.effective);
  figure.els.mde.textContent = mde === null ? 'nothing' : points(mde, 2);
  figure.els.break.textContent = points(config.threshold, 2);
  figure.els.power.textContent = percent(power({
    baseline: config.active.baseline, uplift: config.threshold, ...allocate(config.effective, 0.5),
  }), 0);

  const lost = config.raw - config.effective;
  const clusterNote = config.blocked
    ? 'Splitting inside each group, and not between them, is what makes those units count.'
    : `Comparing whole groups, instead of splitting inside them, throws away about `
      + `${count(lost)} of the ${count(config.raw)} units, because you are really comparing a `
      + `handful of groups and not thousands of individuals.`;
  figure.els.note.textContent = mde === null
    ? `At ${count(config.effective)} units no uplift in range would be caught reliably. `
      + clusterNote
    : `This design catches an uplift of ${points(mde, 2)} four times in five. The change has to `
      + `clear ${points(config.threshold, 2)} to be worth making, so ${mde > config.threshold
        ? `there is a band between the two where the change pays and the test misses it. `
        : `the design settles the question outright. `}`
      + clusterNote;
}

function trial() {
  const config = settings();
  const arms = allocate(config.effective, 0.5);
  const treatedRate = Math.min(0.999, config.active.baseline + config.truth);
  const controlHits = binomialDraw(figure.random, arms.control, config.active.baseline);
  const treatedHits = binomialDraw(figure.random, arms.treated, treatedRate);
  const p = oneSidedPValue(controlHits, arms.control, treatedHits, arms.treated);
  const post = upliftPosterior(controlHits, arms.control, treatedHits, arms.treated);
  const interval = credibleInterval(post, 0.95);
  const loss = expectedLoss(post, config.threshold,
    config.active.valuePerResponse, config.active.eligible);
  const pays = probabilityAbove(post, config.threshold);

  figure.els.frequentist.textContent = `${count(treatedHits)} of ${count(arms.treated)} responded `
    + `against ${count(controlHits)} of ${count(arms.control)}. One-sided p is ${p.toFixed(3)}, `
    + `${p < 0.05 ? 'which clears the usual line.' : 'which does not clear the usual line, so the '
      + 'conventional write-up is "no significant difference" and the question goes back to '
      + 'whoever argues hardest.'}`;

  figure.els.bayes.textContent = `The uplift is most likely ${points(posteriorMean(post), 2)}, `
    + `somewhere between ${points(interval.low, 2)} and ${points(interval.high, 2)}. `
    + `The chance it pays for itself is ${percent(pays, 0)}. Going ahead and being wrong costs `
    + `about ${money(loss.rolloutDollars)} across the ${count(config.active.eligible)} `
    + `${config.active.people}, and holding when it would have paid costs about `
    + `${money(loss.holdDollars)}.`;

  const goAhead = loss.rolloutDollars < loss.holdDollars;
  figure.els.verdict.textContent = goAhead
    ? 'Make the change, and keep measuring'
    : 'Hold, and keep measuring';
  figure.els.verdict.className = `dx-verdict ${goAhead ? 'is-good' : 'is-warn'}`;
}

function update({ fresh = false } = {}) {
  if (fresh) figure.random = rng(figure.seed += 1);
  readouts();
  trial();
  draw();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-small-canvas'),
    seed: 20261215,
    random: rng(20261215),
    els: {
      base: byId('dx-sm-base'),
      rounds: byId('dx-sm-rounds'),
      sites: byId('dx-sm-sites'),
      blocked: byId('dx-sm-blocked'),
      truth: byId('dx-sm-truth'),
      again: byId('dx-sm-again'),
      baseOut: byId('dx-sm-base-out'),
      roundsOut: byId('dx-sm-rounds-out'),
      sitesOut: byId('dx-sm-sites-out'),
      truthOut: byId('dx-sm-truth-out'),
      effective: byId('dx-sm-effective'),
      mde: byId('dx-sm-mde'),
      break: byId('dx-sm-break'),
      power: byId('dx-sm-power'),
      note: byId('dx-sm-note'),
      verdict: byId('dx-sm-verdict'),
      frequentist: byId('dx-sm-frequentist'),
      bayes: byId('dx-sm-bayes'),
    },
  };

  for (const control of ['base', 'rounds', 'sites', 'truth']) {
    figure.els[control].addEventListener('input', () => update());
  }
  figure.els.blocked.addEventListener('change', () => update());
  figure.els.again.addEventListener('click', () => update({ fresh: true }));
  onResize(draw);

  onScenario(() => update());
  drawWhenStyled(draw);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = typeof document === 'undefined' ? null : document.getElementById('dx-small-mount');
if (host) mount(host);
