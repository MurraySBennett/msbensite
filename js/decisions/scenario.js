/*
 * The six interchangeable scenarios, and the switcher that swaps them.
 *
 * The statistics on this page do not care whose problem it is, and saying so is
 * less convincing than showing it. One decision is described in scenario-neutral
 * prose, and this module swaps the organisation, the money and the labels
 * underneath it. A reader from a bank can read the bank version and a reader
 * from an agency can read theirs, from the same page and the same maths.
 *
 * Deliberately not swapped: the prose. Rewriting sentences by substitution
 * produces clumsy sentences, so every paragraph on the page is written to be
 * true of all six, and only the scenario card, the figures and the money
 * change. The six baselines and prices differ enough that the break-even
 * uplift moves from a fifth of a point to nearly eighteen, which is the most
 * useful thing the switcher demonstrates. The survey sits at the far end of
 * that range and is the one scenario where break-even returns a clear no.
 *
 * The reading service is the default because the page's claim is that the
 * machinery under a decisioning experiment and the machinery under a cognitive
 * experiment are one machinery. Showing a reader what a model thinks and
 * sending a household a letter are the same experiment, so the scenario that
 * makes the claim concrete belongs on the first screen. Its unit is a reading
 * rather than a person, which the livestock scenario had already established.
 *
 * Its value is the second read that a correct first call saves, and not the
 * cost of a missed melanoma. The arithmetic accepts either and only one of them
 * belongs on a public page. Do not price the disease here.
 *
 * The survey is the odd one out and is still worth switching to. Its cost is
 * not money paid out per respondent but volunteers lost from a weekly panel,
 * and a volunteer who leaves takes every future report with them. The
 * arithmetic is identical and what the two numbers mean is not.
 *
 * Cropping was considered and rejected. Yield is continuous tonnes per hectare
 * over a few dozen paddocks, which needs a different likelihood and sits in a
 * different power regime entirely, so it would have meant pretending a
 * continuous outcome was binary. Livestock fits without pretending anything:
 * a ewe scans pregnant or she does not, there are tens of thousands of them,
 * the supplement costs money per head and a lamb is worth money.
 */

export const SCENARIOS = {
  melanoma: {
    key: 'melanoma',
    tab: 'Decision aid',
    organisation: 'A dermoscopy reading service',
    summary: 'A reading service works through 26,000 dermoscopy images a year. A reader calls each one benign or suspicious, and the service is deciding whether to put the model\'s confidence in its own call on the screen beside the image.',
    change: 'the model\'s confidence in its own call, on the screen beside the image',
    changeNoun: 'advice',
    action: 'was called correctly on the first read',
    actionNoun: 'correct call',
    person: 'reading',
    people: 'readings',
    unitLabel: 'Readings in the queue',
    /*
     * The cost is the reader's attention more than the compute. Both are real
     * and the seconds dominate, which is the thing a reader from this field
     * will recognise and a reader from a bank will not.
     */
    costPerMessage: 0.95,
    costNote: 'the inference pass that produces the advice, plus the reader seconds spent on it',
    /*
     * The second read a correct first call saves, which is an operational cost
     * the service already carries. See the note at the top of this file: the
     * value is never the cost of a missed melanoma.
     */
    valuePerResponse: 58,
    valueNote: 'the second read that one more correct first call saves',
    eligible: 26000,
    baseline: 0.8,
    baselineNote: 'the share of images called correctly with no advice shown',
  },
  survey: {
    key: 'survey',
    tab: 'Health survey',
    organisation: 'A national health surveillance survey',
    summary: 'A weekly health surveillance survey goes to 140,000 volunteers, each reporting symptoms for their household. One question is being reworded to spell out what counts instead of leaving it to the reader.',
    change: 'the reworded symptom question, which is clearer and longer',
    changeNoun: 'new wording',
    action: 'gave a usable symptom report that week',
    actionNoun: 'usable report',
    person: 'respondent',
    people: 'respondents',
    unitLabel: 'Respondents in the panel',
    /*
     * The only scenario whose cost is not money paid out, and the only one that
     * cannot pay. A longer question costs respondents, and on a voluntary
     * weekly panel the ones it costs do not come back. So the loss is not one
     * report but every report that volunteer would still have given, which is
     * burnout rather than abandonment and is the worry this scenario was
     * drawn from.
     *
     * 0.6% leave, each with about 40 further weekly waves in them at the 74%
     * usable rate, so one departure costs 40 * 0.74 * 18 and the per-respondent
     * cost is 0.006 of that. Break-even lands near 17.8 points against a
     * baseline of 74%, which would need usable reports at 92%. Nothing the
     * rewording could plausibly buy clears it.
     *
     * Pricing attrition rather than abandonment moves break-even by roughly the
     * expected remaining waves, which is why the earlier 0.11 was not a smaller
     * version of this number but a different quantity.
     */
    costPerMessage: 3.2,
    costNote: 'the 0.6% of respondents who leave the panel, priced at every weekly report they would still have given',
    valuePerResponse: 18,
    valueNote: 'the analytic value of one usable weekly report',
    eligible: 140000,
    baseline: 0.74,
    baselineNote: 'the share of reports usable under the current wording',
  },
  rebate: {
    key: 'rebate',
    tab: 'Government',
    organisation: 'State Revenue Office',
    summary: 'A state agency has 95,000 households that look eligible for a rebate they have never claimed.',
    change: 'a plain-language letter saying what the rebate is and how to claim it',
    changeNoun: 'letter',
    action: 'lodged a claim within eight weeks',
    actionNoun: 'claim',
    person: 'household',
    people: 'households',
    unitLabel: 'Households eligible',
    costPerMessage: 1.1,
    costNote: 'printing, postage and handling',
    valuePerResponse: 580,
    valueNote: 'the average rebate that reaches a household that claims',
    eligible: 95000,
    baseline: 0.062,
    baselineNote: 'the rate at which eligible households claim with no letter sent',
  },
  savings: {
    key: 'savings',
    tab: 'Bank',
    organisation: 'Harbour Mutual Bank',
    summary: 'A retail bank has 240,000 customers holding balances in an account paying almost no interest.',
    change: 'a prompt in the app and by email showing what the same money would earn in a savings account',
    changeNoun: 'prompt',
    action: 'moved money into a savings account within eight weeks',
    actionNoun: 'move',
    person: 'customer',
    people: 'customers',
    unitLabel: 'Customers eligible',
    costPerMessage: 1.8,
    costNote: 'build, send and the servicing cost of the switch',
    valuePerResponse: 145,
    valueNote: 'the net margin on a balance that moves and stays',
    eligible: 240000,
    baseline: 0.041,
    baselineNote: 'the rate at which these customers move money on their own',
  },
  renewal: {
    key: 'renewal',
    tab: 'Insurer',
    organisation: 'Tasman General Insurance',
    summary: 'A general insurer has 180,000 home policies coming up for renewal over the year.',
    change: 'a renewal reminder that names a cheaper comparable cover the household already qualifies for',
    changeNoun: 'reminder',
    action: 'renewed within thirty days of the notice',
    actionNoun: 'renewal',
    person: 'policyholder',
    people: 'policyholders',
    unitLabel: 'Policies up for renewal',
    costPerMessage: 2.4,
    costNote: 'the notice, plus the premium given up on the cheaper cover',
    valuePerResponse: 310,
    valueNote: 'the expected margin on a policy that renews instead of lapsing',
    eligible: 180000,
    baseline: 0.118,
    baselineNote: 'the rate at which these policies renew with no reminder sent',
  },
  livestock: {
    key: 'livestock',
    tab: 'Livestock',
    organisation: 'A producer group of eleven sheep farms',
    summary: 'Eleven farms want to know whether a supplement at joining is worth giving. One farm runs about 2,800 ewes, which on its own settles the question about as often as a coin toss, so the eleven run it together over 31,000 ewes.',
    change: 'a trace-element supplement given in the yards at joining',
    changeNoun: 'supplement',
    action: 'scanned pregnant at the end of joining',
    actionNoun: 'pregnancy',
    person: 'ewe',
    people: 'ewes',
    unitLabel: 'Ewes across the group',
    costPerMessage: 2.4,
    costNote: 'the supplement itself plus the extra handling through the yards',
    valuePerResponse: 95,
    valueNote: 'the margin on one extra lamb weaned',
    eligible: 31000,
    baseline: 0.86,
    baselineNote: 'the share scanning pregnant with no supplement given',
    // A ewe is scanned once, at the end, so there is no response time to
    // model. Section 7 reports that rather than inventing a clock.
    hasTiming: false,
    /*
     * The scale is the point, not a detail. A single commercial flock gives
     * about a coin toss of detecting an uplift this size, so the scenario is a
     * group of farms rather than one very large one. That is both what actually
     * happens in on-farm research and the cleanest way into section 5, where
     * the farms become the groups that share strength.
     */
  },
};

export const DEFAULT_SCENARIO = 'melanoma';

let active = SCENARIOS[DEFAULT_SCENARIO];
const listeners = new Set();

/** The scenario every widget on the page is currently working from. */
export function scenario() {
  return active;
}

/** The uplift the change has to buy before it pays for itself. */
export function breakEven(which = active) {
  return which.costPerMessage / which.valuePerResponse;
}

/**
 * Run a function now and again whenever the scenario changes.
 * Every widget registers one of these, which is how the whole page moves at once.
 */
export function onScenario(listener) {
  listeners.add(listener);
  listener(active);
  return () => listeners.delete(listener);
}

export function setScenario(key) {
  if (!SCENARIOS[key] || SCENARIOS[key] === active) return;
  active = SCENARIOS[key];
  fillTerms();
  for (const listener of listeners) listener(active);
}

// ---------------------------------------------------------------------------
// Formatting, shared because the page would otherwise disagree with itself
// about how many decimal places a response rate has
// ---------------------------------------------------------------------------

export const money = (value) => {
  const rounded = Math.round(value);
  if (Math.abs(rounded) >= 1000000) return `$${(value / 1000000).toFixed(1)}m`;
  return `$${rounded.toLocaleString('en-AU')}`;
};

export const exactMoney = (value) => `$${value.toFixed(2)}`;

export const count = (value) => Math.round(value).toLocaleString('en-AU');

/** A rate as a percentage. Uplifts on this page are quoted in percentage points. */
export const percent = (value, places = 2) => `${(value * 100).toFixed(places)}%`;

export const points = (value, places = 2) => `${(value * 100).toFixed(places)} points`;

// ---------------------------------------------------------------------------
// Terms in the page
// ---------------------------------------------------------------------------

const TERMS = {
  organisation: (s) => s.organisation,
  summary: (s) => s.summary,
  change: (s) => s.change,
  'change-noun': (s) => s.changeNoun,
  action: (s) => s.action,
  'action-noun': (s) => s.actionNoun,
  person: (s) => s.person,
  people: (s) => s.people,
  cost: (s) => exactMoney(s.costPerMessage),
  'cost-note': (s) => s.costNote,
  value: (s) => money(s.valuePerResponse),
  'value-note': (s) => s.valueNote,
  eligible: (s) => count(s.eligible),
  'unit-label': (s) => s.unitLabel,
  baseline: (s) => percent(s.baseline, 1),
  'baseline-note': (s) => s.baselineNote,
  'break-even': (s) => points(breakEven(s)),
};

function fillTerms() {
  for (const node of document.querySelectorAll('[data-term]')) {
    const term = TERMS[node.dataset.term];
    if (term) node.textContent = term(active);
  }
}

function mountSwitcher(mount) {
  mount.innerHTML = `
    <div class="dx-switch" role="group" aria-label="Choose a scenario">
      ${Object.values(SCENARIOS).map((s) => `
        <button type="button" data-scenario="${s.key}"
                aria-pressed="${s.key === DEFAULT_SCENARIO ? 'true' : 'false'}">${s.tab}</button>`).join('')}
    </div>
    <p class="dx-switch-note">
      The same decision in six places. Changing it changes the organisation,
      the prices and the figures, and nothing else on the page.
    </p>`;
  mount.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-scenario]');
    if (!button) return;
    setScenario(button.dataset.scenario);
    for (const other of mount.querySelectorAll('button[data-scenario]')) {
      other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
    }
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

// Guarded so the widget modules that import this one can themselves be imported
// outside a browser, where there is no page to fill in and only their pure
// parts are wanted. tests/decisions-engine.mjs does exactly that.
if (typeof document !== 'undefined') {
  const switchMount = document.getElementById('dx-switch-mount');
  if (switchMount) mountSwitcher(switchMount);
  fillTerms();
}
