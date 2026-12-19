/*
 * Section 1: four kinds of person, and why targeting flatters a report.
 *
 * The figure is a census of 480 depicted people rather than a sample of them,
 * and the split is balanced within each of the four kinds rather than drawn at
 * random. Both of those are deliberate. This section is about whether the
 * quantity being measured is the one that was asked for, which is a separate
 * problem from whether there is enough data to measure it, and mixing the two
 * here would blur both. Noise arrives in section 2.
 *
 * Drawing the split at random instead, which is what an earlier version did,
 * put a two percentage point swing on 480 people and produced an opening figure
 * reporting an uplift of -0.8 points against a true +1.0, while the paragraph
 * underneath it said the two agree. A reader is right to believe the figure
 * over the prose, so the figure had to stop saying that.
 */

import { palette, fitCanvas, onResize, drawWhenStyled, label } from './draw.js';
import { onScenario, percent, points } from './scenario.js';

const COLUMNS = 24;
const ROWS = 20;
const TOTAL = COLUMNS * ROWS;

/*
 * The share who would have responded and are stopped by the message. Fixed
 * rather than exposed, because four sliders on the page's opening figure is
 * more than it needs. Set small and non-zero because a put-off group of exactly
 * nobody is the one assumption about this that is certainly wrong.
 */
const PUT_OFF_FLOOR = 0.004;

const TYPES = {
  going: { key: 'going', name: 'Already going', respondsAlone: true, respondsMessaged: true },
  persuadable: { key: 'persuadable', name: 'Persuadable', respondsAlone: false, respondsMessaged: true },
  putOff: { key: 'putOff', name: 'Put off', respondsAlone: true, respondsMessaged: false },
  never: { key: 'never', name: 'Never going', respondsAlone: false, respondsMessaged: false },
};

let figure = null;

function markup() {
  return `
    <div class="dx-plot">
      <canvas id="dx-question-canvas" class="dx-canvas"
              role="img" aria-label="A population of 480 people sorted into four kinds, beside the response rates an experiment on them would report"></canvas>
      <div class="dx-legend">
        <span><i class="dx-swatch is-control-soft"></i>Already going</span>
        <span><i class="dx-swatch is-treated"></i>Persuadable</span>
        <span><i class="dx-swatch is-warn"></i>Put off</span>
        <span><i class="dx-swatch is-none"></i>Never going</span>
      </div>
      <div class="dx-controls">
        <label class="dx-control">
          <span>Baseline response rate <output id="dx-q-base-out"></output></span>
          <input type="range" id="dx-q-base" min="2" max="95" step="0.5" value="74" />
        </label>
        <label class="dx-control" id="dx-q-uplift-control">
          <span>True uplift <output id="dx-q-uplift-out"></output></span>
          <input type="range" id="dx-q-uplift" min="-1.5" max="4" step="0.1" value="1" />
        </label>
        <label class="dx-control">
          <span>How well targeting picks responders <output id="dx-q-target-out"></output></span>
          <input type="range" id="dx-q-target" min="0" max="100" step="5" value="0" />
        </label>
        <label class="dx-toggle">
          <input type="checkbox" id="dx-q-hide" />
          Hide the true uplift from me
        </label>
      </div>
      <dl class="dx-stats">
        <div class="dx-stat is-treated">
          <dt>Response rate, got it</dt>
          <dd id="dx-q-treated">&mdash;</dd>
        </div>
        <div class="dx-stat is-control">
          <dt>Response rate, held back</dt>
          <dd id="dx-q-control">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>Reported uplift</dt>
          <dd id="dx-q-measured">&mdash;</dd>
        </div>
        <div class="dx-stat">
          <dt>True uplift</dt>
          <dd id="dx-q-truth">&mdash;</dd>
        </div>
      </dl>
      <p class="dx-note" id="dx-q-note"></p>
    </div>`;
}

/*
 * Build the population, assign the message, and count what an analyst would
 * see. Everything downstream reads this one object.
 *
 * Exported so that tests/decisions-engine.mjs can hold the figure's central
 * claim to account: with targeting at nought what a report would say equals the
 * true uplift, and turning targeting up makes the report overstate it.
 */
export function population(baseline, uplift, targeting) {
  const persuadable = Math.max(0, uplift) + PUT_OFF_FLOOR;
  const putOff = Math.max(0, persuadable - uplift);
  const going = Math.max(0, baseline - putOff);
  const counts = {
    going: Math.round(going * TOTAL),
    persuadable: Math.round(persuadable * TOTAL),
    putOff: Math.round(putOff * TOTAL),
  };
  counts.never = Math.max(0, TOTAL - counts.going - counts.persuadable - counts.putOff);

  /*
   * Each person carries their position within their own kind, spread evenly
   * across nought to one. Ranking everybody on that and taking the top half
   * then takes exactly half of every kind, which is the balanced split.
   */
  const people = [];
  for (const key of ['going', 'persuadable', 'putOff', 'never']) {
    for (let i = 0; i < counts[key]; i += 1) {
      people.push({ type: TYPES[key], rank: counts[key] > 1 ? i / (counts[key] - 1) : 0.5 });
    }
  }

  /*
   * A fixed shuffle, so that nudging a slider rearranges the grid as little as
   * the new counts allow and the reader can see what changed. Numerical Recipes
   * constants, the same generator the rest of the page uses.
   */
  let seed = 20261215;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = people.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [people[i], people[j]] = [people[j], people[i]];
  }

  /*
   * Who gets the message. A targeting model scores people on how likely they
   * are to respond, and the thing it can actually see is whether they would
   * respond anyway, which is exactly the wrong thing to see. At zero the score
   * is the within-kind position alone, so every kind splits evenly and the
   * comparison is clean. Turning it up pulls the people who would have
   * responded regardless into the messaged group.
   */
  people.forEach((person) => {
    person.score = targeting * (person.type.respondsAlone ? 1 : 0)
      + (1 - targeting) * person.rank;
  });
  const ranked = [...people].sort((a, b) => b.score - a.score);
  ranked.forEach((person, index) => { person.messaged = index < TOTAL / 2; });

  let treatedHits = 0;
  let treatedTotal = 0;
  let controlHits = 0;
  let controlTotal = 0;
  for (const person of people) {
    if (person.messaged) {
      treatedTotal += 1;
      if (person.type.respondsMessaged) treatedHits += 1;
    } else {
      controlTotal += 1;
      if (person.type.respondsAlone) controlHits += 1;
    }
  }

  return {
    people,
    counts,
    treatedRate: treatedHits / treatedTotal,
    controlRate: controlHits / controlTotal,
    trueUplift: (counts.persuadable - counts.putOff) / TOTAL,
  };
}

function draw() {
  const fitted = fitCanvas(figure.canvas, 0.52);
  if (!fitted) return;
  const { ctx, width, height } = fitted;
  const ink = palette();
  const colourFor = {
    going: ink.controlSoft,
    persuadable: ink.treated,
    putOff: ink.warn,
    never: ink.grid,
  };

  const gridWidth = Math.max(140, width * 0.62);
  const barsLeft = gridWidth + Math.max(16, width * 0.04);
  const cell = Math.min(gridWidth / COLUMNS, (height - 18) / ROWS);
  const dot = Math.max(1.6, cell * 0.36);
  const gridTop = 14;

  label(ctx, `${TOTAL} people, one dot each`, 0, 4, ink.inkSoft, { size: 10, baseline: 'top' });

  figure.state.people.forEach((person, index) => {
    const column = index % COLUMNS;
    const row = Math.floor(index / COLUMNS);
    const x = column * cell + cell / 2;
    const y = gridTop + row * cell + cell / 2;
    ctx.beginPath();
    ctx.arc(x, y, dot, 0, 2 * Math.PI);
    ctx.fillStyle = colourFor[person.type.key];
    ctx.globalAlpha = person.messaged ? 1 : 0.32;
    ctx.fill();
    ctx.globalAlpha = 1;
    // A ring marks the people who were sent the message, so the two groups can
    // be told apart without relying on the fill alpha alone.
    if (person.messaged) {
      ctx.beginPath();
      ctx.arc(x, y, dot + 1.4, 0, 2 * Math.PI);
      ctx.strokeStyle = ink.ink;
      ctx.lineWidth = 0.6;
      ctx.globalAlpha = 0.35;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });

  // Two bars: what the analyst sees.
  const barWidth = Math.max(26, (width - barsLeft) * 0.3);
  const plotTop = gridTop + 16;
  const plotBottom = height - 28;
  const plotHeight = plotBottom - plotTop;
  const ceiling = Math.min(1, Math.max(0.08, figure.state.treatedRate,
    figure.state.controlRate) * 1.25);
  const yOf = (rate) => plotBottom - (rate / ceiling) * plotHeight;

  ctx.strokeStyle = ink.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(barsLeft, plotBottom + 0.5);
  ctx.lineTo(width, plotBottom + 0.5);
  ctx.stroke();

  const bars = [
    { rate: figure.state.treatedRate, colour: ink.treated, name: 'Messaged' },
    { rate: figure.state.controlRate, colour: ink.control, name: 'Held back' },
  ];
  bars.forEach((bar, index) => {
    const x = barsLeft + index * (barWidth + Math.max(10, barWidth * 0.35));
    const top = yOf(bar.rate);
    ctx.fillStyle = bar.colour;
    ctx.fillRect(x, top, barWidth, plotBottom - top);
    label(ctx, percent(bar.rate, 1), x + barWidth / 2, top - 5, bar.colour,
      { align: 'center', baseline: 'bottom', size: 11, bold: true });
    label(ctx, bar.name, x + barWidth / 2, plotBottom + 6, ink.inkSoft,
      { align: 'center', baseline: 'top', size: 10 });
  });

  label(ctx, 'What the analyst sees', barsLeft, 4, ink.inkSoft, { size: 10, baseline: 'top' });
}

function update() {
  const baseline = Number(figure.els.baseline.value) / 100;
  const uplift = Number(figure.els.uplift.value) / 100;
  const targeting = Number(figure.els.targeting.value) / 100;
  const hidden = figure.els.hide.checked;

  figure.state = population(baseline, uplift, targeting);

  figure.els.baseOut.textContent = percent(baseline, 1);
  figure.els.targetOut.textContent = targeting === 0 ? 'at random' : percent(targeting, 0);
  figure.els.upliftOut.textContent = hidden ? '•••' : points(uplift, 1);
  figure.els.upliftControl.classList.toggle('is-hidden', hidden);

  figure.els.treated.textContent = percent(figure.state.treatedRate, 1);
  figure.els.control.textContent = percent(figure.state.controlRate, 1);
  const measured = figure.state.treatedRate - figure.state.controlRate;
  figure.els.measured.textContent = points(measured, 1);
  figure.els.truth.textContent = hidden ? '•••' : points(figure.state.trueUplift, 1);

  const gap = measured - figure.state.trueUplift;
  if (targeting === 0) {
    figure.els.note.textContent = 'The change is going out without regard to who is likely to '
      + 'respond, so the two groups differ only in whether it reached them. What a report would say '
      + 'and what is true then agree, give or take the rounding to whole people.';
  } else {
    figure.els.note.textContent = `Targeting is picking people who were going to respond anyway. `
      + `A report would claim ${points(measured, 1)} of uplift where the truth is `
      + `${hidden ? 'the figure you have hidden' : points(figure.state.trueUplift, 1)}, `
      + `an overstatement of ${points(gap, 1)}. Nothing in the data gives that away, which is why `
      + `the comparison group has to be picked the same way as the group that got it.`;
  }

  draw();
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  figure = {
    canvas: byId('dx-question-canvas'),
    state: null,
    els: {
      baseline: byId('dx-q-base'),
      uplift: byId('dx-q-uplift'),
      targeting: byId('dx-q-target'),
      hide: byId('dx-q-hide'),
      baseOut: byId('dx-q-base-out'),
      upliftOut: byId('dx-q-uplift-out'),
      targetOut: byId('dx-q-target-out'),
      upliftControl: byId('dx-q-uplift-control'),
      treated: byId('dx-q-treated'),
      control: byId('dx-q-control'),
      measured: byId('dx-q-measured'),
      truth: byId('dx-q-truth'),
      note: byId('dx-q-note'),
    },
  };

  // The legend swatches take their colours from the same palette the canvas
  // does, so the two cannot drift apart.

  for (const control of ['baseline', 'uplift', 'targeting']) {
    figure.els[control].addEventListener('input', update);
  }
  figure.els.hide.addEventListener('change', update);
  onResize(() => { if (figure.state) draw(); });

  // The scenario sets the baseline the section opens on, so the opening picture
  // is the one the scenario card has just described.
  onScenario((active) => {
    figure.els.baseline.value = String(Math.round(active.baseline * 1000) / 10);
    update();
  });
  drawWhenStyled(() => { if (figure.state) draw(); });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

// Guarded so the module can be imported by a test outside a browser, where the
// figure has nothing to mount on and only the population maths is wanted.
const host = typeof document === 'undefined' ? null : document.getElementById('dx-question-mount');
if (host) mount(host);
