/*
 * Section 6: the panel a decision-maker actually reads.
 *
 * This subscribes to section 3's experiment rather than running one of its own.
 * A separate simulation here would be simpler to write and would quietly
 * contradict the figure a reader had just been watching, which is the one thing
 * a handover panel must not do.
 *
 * The recommendation is made by comparing the two expected losses, not by
 * thresholding a probability. Those two agree most of the time and come apart
 * exactly when the decision is interesting, which is when one mistake costs far
 * more than the other.
 */

import { onSummary } from './posterior.js';
import { money, count, points, percent } from './scenario.js';

let panel = null;

function markup() {
  return `
    <div class="dx-handover" aria-live="polite">
      <h3>Recommendation</h3>
      <p class="dx-verdict" id="dx-hand-verdict">Waiting for results</p>
      <div class="dx-handover-body">
        <div>
          <h3>The test</h3>
          <p id="dx-hand-did"></p>
          <h3>The result</h3>
          <p id="dx-hand-found"></p>
        </div>
        <div>
          <h3>Uncertainty</h3>
          <p id="dx-hand-sure"></p>
          <h3>Cost of error</h3>
          <p id="dx-hand-cost"></p>
        </div>
      </div>
    </div>`;
}

/*
 * Three outcomes rather than two. "Keep going" exists because an experiment
 * part way through with both losses still large is a real state, and reporting
 * it as a lean either way would be the most misleading thing on the page.
 */
function verdict(summary) {
  const { loss, scenario: active, paysForItself } = summary;
  const finished = summary.week >= summary.weeks;
  const leading = loss.rolloutDollars < loss.holdDollars ? 'rollout' : 'hold';
  const regret = Math.min(loss.rolloutDollars, loss.holdDollars);
  // A twentieth of a percent of the value at stake across the eligible
  // population, which is the scale at which further waiting stops paying for
  // itself against the cost of delay.
  const tolerance = 0.0005 * active.valuePerResponse * active.eligible;

  if (!finished && regret > tolerance) {
    return {
      tone: '',
      headline: 'Keep the test running',
      why: `Both ways of being wrong still cost more than waiting does. `
        + `Rolling out now risks ${money(loss.rolloutDollars)} and stopping now risks `
        + `${money(loss.holdDollars)}, and another few weeks of results will cut whichever of `
        + `those turns out to matter.`,
    };
  }
  if (leading === 'rollout') {
    return {
      tone: 'is-good',
      headline: `Roll the ${active.changeNoun} out to all ${count(active.eligible)} ${active.people}`,
      why: `The uplift is very likely to clear what the ${active.changeNoun} costs. `
        + `Going ahead and being wrong is the cheaper of the two mistakes by `
        + `${money(loss.holdDollars - loss.rolloutDollars)}.`,
    };
  }
  return {
    tone: 'is-warn',
    headline: `Do not roll the ${active.changeNoun} out yet`,
    why: `The uplift has probably not cleared what the ${active.changeNoun} costs. `
      + `With the chance of paying for itself at ${percent(paysForItself, 0)}, holding and being wrong `
      + `is the cheaper mistake by ${money(loss.rolloutDollars - loss.holdDollars)}.`,
  };
}

function render(summary) {
  if (!panel) return;
  if (!summary) {
    panel.els.verdict.textContent = 'Waiting for results';
    panel.els.verdict.className = 'dx-verdict';
    for (const key of ['did', 'found', 'sure', 'cost']) panel.els[key].textContent = '';
    return;
  }

  const { scenario: active, loss, interval } = summary;
  const call = verdict(summary);
  panel.els.verdict.textContent = call.headline;
  panel.els.verdict.className = `dx-verdict ${call.tone}`.trim();

  panel.els.did.textContent = `We gave the ${active.changeNoun} to `
    + `${count(summary.seen.treated)} ${active.people} picked at random and held `
    + `${count(summary.seen.control)} back as a comparison. A response means they `
    + `${active.action}. The test is ${summary.week} of ${summary.weeks} weeks through.`;

  panel.els.found.textContent = `${percent(summary.hits.treated / Math.max(1, summary.seen.treated), 1)} `
    + `of those who got it responded, against `
    + `${percent(summary.hits.control / Math.max(1, summary.seen.control), 1)} of those held back. `
    + `That is an uplift of about ${points(summary.mean, 2)}. The ${active.changeNoun} needs `
    + `${points(summary.threshold, 2)} to pay for itself.`;

  /*
   * Phrased to avoid an article in front of a percentage. "a 77% chance" is
   * right and "a 81% chance" is wrong, and which applies depends on how the
   * number is said aloud, so the sentence is built without the article at all.
   */
  panel.els.sure.textContent = `The uplift is between ${points(interval.low, 2)} and `
    + `${points(interval.high, 2)}, with 95% of the remaining doubt inside that range. `
    + `The chance it pays for itself is ${percent(summary.paysForItself, 0)}, and the chance `
    + `it does anything at all is ${percent(summary.beatsControl, 0)}. `
    + `${call.why}`;

  panel.els.cost.textContent = `If we roll it out to everybody and the uplift does not cover the cost, `
    + `we expect to lose ${money(loss.rolloutDollars)} across the `
    + `${count(active.eligible)} ${active.people}. If we hold and it would have paid, we expect to `
    + `give up ${money(loss.holdDollars)}. Those two figures are what the decision turns on, and `
    + `they are not close to equal.`;
}

function mount(host) {
  host.innerHTML = markup();
  const byId = (id) => document.getElementById(id);
  panel = {
    els: {
      verdict: byId('dx-hand-verdict'),
      did: byId('dx-hand-did'),
      found: byId('dx-hand-found'),
      sure: byId('dx-hand-sure'),
      cost: byId('dx-hand-cost'),
    },
  };
  onSummary(render);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const host = document.getElementById('dx-handover-mount');
if (host) mount(host);
