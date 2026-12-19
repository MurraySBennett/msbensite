# Decision experiment walkthrough — plan

**Goal:** Ship `/decision-experiments.html`, a hand-written walkthrough of one
decision: whether to send an offer, and how to tell whether it caused anything.
Simulated data only, labelled as simulated. Audience is bank, insurer and
government decision-science teams. Framed as how Murray would approach the
problem, never as client work he has done.

**Status:** building. Not committed, not pushed, on Murray's instruction.

## Why not `/walkthroughs/`

`build_site.py:413-415` resolves `by_id[project_id]` for every entry in
`WALKTHROUGH_PAGES`, so a walkthrough must be a second page for a project that
already exists in `data/projects-index.json`, with a `data/projects/<id>/`
folder supplying its title and summary. This page is not a research project and
inventing an index entry for it would both misdescribe it and disturb
`test_build_site.py:130-157`, which counts walkthrough tiles against that index.

It ships as a core page instead, the pattern `experiments.html` already uses: in
`CORE_PAGES`, with its own `page_info` entry for metadata, and no nav item. It
borrows the melanoma walkthrough's *style* — section rail, one module per
widget, `role="img"` canvases, provenance line under each figure — which is what
"match the existing walkthrough style" asks for.

Consequence: it gets the default site CSP, not the relaxed `/walkthroughs/*`
one. No webR, no `wasm-unsafe-eval`, no inline script. Every module is loaded by
`src` like melanoma's, which also means `validate()` catches a missing one.

## Scenario

One decision, three interchangeable skins, chosen by a switcher. In all three
the message helps the recipient do something in their own interest, so the
holdout's cost is honest in both directions: the organisation forgoes value and
the held-out people forgo the thing the message was telling them about.

| Skin | Organisation | Message | Action | Cost `c` | Value `V` | Eligible |
|---|---|---|---|---:|---:|---:|
| `rebate` (default) | State Revenue Office | letter about an unclaimed rebate | claim lodged within 8 weeks | $1.10 | $580 | 95,000 |
| `savings` | Harbour Mutual Bank | prompt that idle savings could earn more | moved savings within 8 weeks | $1.80 | $145 | 240,000 |
| `renewal` | Tasman General Insurance | renewal reminder with cheaper comparable cover | renewed within 30 days | $2.40 | $310 | 180,000 |

Prose is written scenario-neutral. The switcher changes the scenario card, the
dollar figures, the axis and readout labels, and nothing else.

## Break-even uplift

The decision is not whether the uplift is positive. It is whether the uplift
clears what the message costs:

    break-even uplift  t* = c / V

Plain reading: the offer has to lift the response rate by at least enough extra
responses to pay for sending it to everybody. Sections 3, 4 and 6 all test
`delta > t*`, not `delta > 0`. That is the difference between a statistics
exercise and a decision, and it is the page's argument.

## Statistics, pinned

`p0` baseline response rate, `tau` true uplift in percentage points,
`p1 = p0 + tau`. `N` total sample, holdout fraction `h`, `n0 = round(N h)`
control, `n1 = N - n0` treated.

1. **Power** (section 2). Closed form as the smooth curve, live Monte Carlo as
   the headline, drawn together so they visibly agree.
   - `se0 = sqrt(pbar (1-pbar) (1/n0 + 1/n1))`, `pbar = (n0 p0 + n1 p1)/N`
   - `se1 = sqrt(p0(1-p0)/n0 + p1(1-p1)/n1)`
   - `power = Phi((|tau| - z_{1-alpha/2} se0) / se1)`
   - Holdout cost at the reader's own truth: `n0 (tau V - c)` when positive.
2. **Posterior** (section 3). Conjugate, `Beta(1,1)` priors. Posterior for an
   arm with `s` of `n` is `Beta(1+s, 1+n-s)`. The uplift density is the
   numerical convolution of the two Beta densities on a fixed grid, not a
   histogram of draws, so the animation is smooth and deterministic and the R
   script can reproduce the same numbers to the grid's resolution.
   - `P(delta > t*)` by summing that grid.
   - `loss(roll out) = V E[max(0, t* - delta)]`, `loss(hold) = V E[max(0, delta - t*)]`,
     both times the eligible population.
   - RNG appears only in generating the simulated results that stream in.
3. **Stopping** (section 4). Fixed-`N` single test against stop-when-expected-
   loss-falls-below-epsilon. Peeking is simulated under `tau = 0`: test at every
   interim look, record whether `p < 0.05` was ever crossed, plot the cumulative
   false-positive rate against the number of looks. The loss rule's own error
   rate under the same null is simulated beside it, because it is not free
   either and saying so is the honest version of this section.
4. **Segments** (section 5). Six bands of one customer feature. No pooling is
   the per-segment difference with its own standard error. Partial pooling is a
   normal-normal hierarchical model, `d_j ~ N(mu, tau^2 + s_j^2)`, fitted by
   maximum marginal likelihood: profile `mu_hat = sum(w_j d_j)/sum(w_j)` with
   `w_j = 1/(tau^2 + s_j^2)`, and a one-dimensional search over `tau^2`. Shrunk
   estimate `(d_j/s_j^2 + mu_hat/tau_hat^2)/(1/s_j^2 + 1/tau_hat^2)`. Labelled on
   the page as the fast stand-in for the Stan fit in the R script, not as
   something else.
5. **Binomial sampling.** Exact, by the Relles order-statistic recursion: the
   `a`th smallest of `n` uniforms is `Beta(a, n+1-a)`, so recurse on whichever
   side of `p` it falls. Gamma draws by Marsaglia-Tsang. Needed because a
   section-2 sweep wants thousands of draws at `n` in the tens of thousands and
   summing Bernoullis is far too slow, while a normal approximation would put
   the thing being demonstrated into the demonstration.

Every formula on the page carries a one-line plain reading.

## Files

Create:
- `decision-experiments.html`
- `css/decisions.css`
- `js/decisions/stats.js` — pure, DOM-free, the only shared module
- `js/decisions/scenario.js` — the three skins and the switcher
- `js/decisions/rail.js` — section rail, melanoma's idiom
- `js/decisions/question.js` `holdout.js` `posterior.js` `stopping.js`
  `segments.js` `handover.js` — one per section, each mounting on its own id
- `assets/code/offer-experiment.R` — the companion script, linked from the page
- `tests/decisions-engine.mjs` — `node --test` over `stats.js`

Modify:
- `scripts/build_site.py` — `CORE_PAGES`, a `DECISION_SCRIPTS` tuple, the CSS
  copy tuple, `page_info`, the sitemap list, and the R file
- `tests/core-pages.cjs` — add the route to the width sweep
- `package.json` — chain `test:engine`
- `research.html` — one plain link
- `WORK.md`

## Checks

- `npm run build && npm test` clean, including the new engine tests.
- `stats.js` agrees with `assets/code/offer-experiment.R` on the posterior grid,
  the expected losses and the hierarchical fit.
- Every slider exercised at 1280px and 390px, screenshots of both.
- No `pageerror`, exactly one `h1`, no horizontal overflow at either width.
- Dark mode written twice, for `body.dark-mode` and for
  `@media (prefers-color-scheme: dark) { body:not(.light-mode) ... }`.
- `prefers-reduced-motion: reduce` stops the streaming animation without
  stopping the reader from seeing the result.

## Voice

Australian English. No semicolons, no dash clause-joins, no triads, no
intensifiers, none of the banned words. No claimed client results or experience.
The page says what it is: a worked example on simulated data.
