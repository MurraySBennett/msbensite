# Plan — the counterfactual pass on the decision-experiment page

Two changes, agreed with Murray on 2026-12-17. A new section that reads the
same experiment a second way, and a re-pricing of the survey scenario so its
cost is the worry she actually had.

## Why the section earns its place

The standard this page already applies, set when section 7 was rejected and
rebuilt: a section earns its place if it changes a decision the page is about,
not if it adds sophistication. This one does.

Every case has two futures, Y(0) and Y(1), and the experiment sees one. The
uplift is the share persuaded minus the share put off, and the data pin the
difference and neither term. At the reading service's 80% baseline and a
2-point uplift, the persuaded share can be anywhere in [0.02, 0.20] and the
put-off share anywhere in [0, 0.18]. "Rescued 2% and harmed nobody" and
"rescued 20% and harmed 18%" are the same observation.

That is not a curiosity once harm costs more than a missed gain. With harm
priced at twice a gain, the recommendation flips at a persuaded share of
0.0236, and the identified region runs to 0.20. Only the bottom tenth of a
region the data cannot narrow says roll out. The page's existing rule is the
special case where harm and gain cost the same.

## The maths

New module `js/decisions/strata.js`. `stats.js` is not touched.

With `p0`, `p1` the control and treated response probabilities and
`d = p1 - p0`:

- `fréchet(p0, p1)` → persuaded share in `[max(0, d), min(p1, 1 - p0)]`, with
  put-off `= persuaded - d`. Region width `min(p1, 1-p0) - max(0, d)`.
- `strataAt(p0, p1, t)` → the point at position `t` in `[0, 1]` across that
  region. `t = 0` is the monotonicity assumption, no case is ever harmed, and
  it is the only assumption that point-identifies the strata.
- `netValue(persuaded, putOff, value, kappa, cost)` →
  `value * (persuaded - kappa * putOff) - cost`, with `kappa >= 1` the cost of
  harming one case in units of helping one.
- `flipShare(p0, p1, value, kappa, cost)` → the persuaded share at which the
  recommendation changes, from
  `d*kappa - persuaded*(kappa - 1) = cost/value`.
- `boundsPosterior(aPost, bPost, draws)` → map draws from section 3's two Beta
  posteriors through `fréchet`, giving a posterior over the region's endpoints.

### What the tests must pin

1. **`kappa = 1` reproduces the page.** `netValue >= 0` iff `d >= cost/value`,
   agreeing with `breakEven()` in `scenario.js` to floating point, for a grid
   of scenarios. This is the test that ties the new maths to the old and the
   one most worth having.
2. Fréchet bounds hold: persuaded within `[max(0,d), min(p1,1-p0)]`, put-off
   non-negative, both shares at most 1, across a grid of `p0`, `p1`.
3. `t = 0` gives put-off exactly 0 and persuaded exactly `d`.
4. Region width matches the closed form.
5. `flipShare` at p0 = 0.80, d = 0.02, cost/value = 0.0164, kappa = 2 is
   0.0236, and `netValue` changes sign across it.
6. **The posterior converges to the region, not to a point.** As n goes from
   1e2 to 1e6 the posterior spread of each endpoint falls towards zero while
   the distance between the endpoints holds at the closed-form width. This is
   the section's headline claim, so it is pinned rather than asserted.

## The figures

Two, in `js/decisions/strata-figure.js`, drawn with the existing `draw.js`.

**Figure A, the region.** Two bars, persuaded and put off, with a slider that
moves across the identified region. Both bars grow together, their difference
stays exactly at the observed uplift, and nothing in the data objects. The
slider's label is what the reader is choosing: how much harm they are ruling
out before seeing any data.

**Figure B, the decision.** The same slider plus `kappa`. Reports roll out or
hold, with the expected loss both ways. At `kappa = 1` the whole region agrees
and the panel matches section 8. Above it the region disagrees with itself, and
the flip point is drawn on the slider's track.

Nothing animates until asked. Both figures compute an opening state once and
sit still.

## Placement and prose

A new `<section id="counterfactual">` between `handover` and `close`, so the
page reads as the decision analysis end to end and then a second pass over the
same experiment. Rail entry added.

Parts, in order:

1. The question the uplift cannot answer.
2. The identified region, with figure A.
3. Where the prior stays. A posterior that converges to a region rather than a
   point, and an assumption that no amount of data removes. This is the part
   that makes it Bayesian rather than a restatement.
4. What it costs to not know, with figure B. The section's reason to exist.
5. What narrows it: covariates, richer outcomes, and observing both futures in
   the same case, which is section 6's within-subject design.

Scenario-neutral prose, as the rest of the page. Australian English, no
semicolons, no dash asides, plain noun-phrase headings. No rejected-alternative
asides: the only alternatives raised are ones a reader would genuinely take.

## The survey re-pricing

The scenario prices the cost as 0.6% abandoning one question, at $0.11 a head.
The worry behind it was respondent burnout on a voluntary weekly panel, which
is attrition, so the cost is every future report a departing volunteer would
have given rather than one.

Change to `costPerMessage: 3.20`, from 0.6% leaving a panel where a departing
volunteer had about 40 further weekly waves at a 74% usable rate. Break-even
moves from 0.61 points to about 17.8. Against a 74% baseline that needs usable
reports at 92%, so the change cannot pay, and the page gains the scenario it
lacked: one where break-even returns a clear no.

**The risk, to check rather than assume.** A break-even at 0.178 is an order of
magnitude outside the range every figure was drawn for. Section 3's posterior
marks it on an axis scaled to a 2-point uplift and section 6 draws it across
the minimum-detectable-effect curve. If either clips, reduce the assumed
remaining tenure until it does not, and record the number chosen and why. The
structure is the finding; the multiplier is adjustable.

Prose that follows the price: `scenario.js`'s module comment, the survey
paragraph in section 3, and the break-even range quoted in the same comment and
in section 3.

## Verification

- `npm run test:engine`, with the new tests added to `tests/decisions-engine.mjs`.
- `npm run build`, `npm test`. `check_site.py`'s 18 snake-game failures are the
  known Chromium library gap and are not this page.
- `nix shell nixpkgs#geckodriver --command python3 scripts/check_decision_page.py
  --shots /tmp/dx`, which must stay clean at 1280 and 390 in both themes. Add
  `counterfactual` to its `SECTIONS`.
- Every figure read at the survey's new price before the price is accepted.
- `murray-writing:my-writing-style` over the new prose before Murray sees it.

## Not in scope

- `stats.js` and `race.js` are untouched.
- No commit and no push. Nothing in this repo has been committed since
  2026-12-15 on Murray's instruction.
- The `STANDALONE_WALKTHROUGHS` routing move stays deferred.
