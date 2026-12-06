# Dutch auction walkthrough — design

Date: 2026-12-06. Status: design, awaiting approval.
Project id: `dutch-auction`. URL: `/walkthroughs/dutch-auction.html`.

## Intent

A third hand-written walkthrough, beside `implicit-attitudes` and
`melanoma-features`, whose subject is a cognitive model rather than an
empirical finding. The reader should come away able to say what the published
Dutch-auction model assumes, what each of its parameters does to one bidder's
behaviour, and what changes when three such bidders compete.

The published paper is Bennett, Mullard, Adam, Steyvers, Brown & Eidels (2020),
*Cognitive Research: Principles and Implications* 5:62 — complete, open access,
and explicitly closed to new roadmap work. The walkthrough is therefore an
exposition of work already done, not a new research claim.

### Why this project

The model has a property the other two walkthroughs don't: its individual-level
machinery and its group-level prediction are separated by exactly one
assumption. A bidder decides by comparing *buy now* against *wait one step*,
and the only place the other two bidders enter is as an assumed distribution
over when somebody else will bid (`model/modelDataSim.R:114`). Scale that up and
the group prediction is a single line, `1-(1-F)^3`
(`model/modelDataSim.R:171`). That makes "here is the individual, here is the
group, here is what joins them" a structural property of the model rather than a
narrative the page imposes.

It also means the page has a natural closing question. The 2020 model's
opponents are a belief, i.i.d. and never updated. The live `sbi-model-family`
branch asks what happens if the three bidders are instead simulated as three
real players, and M1, the first member of that family, is forty lines of
closed-form arithmetic. The walkthrough ends by handing the reader that
alternative to operate.

## Goals

1. The reader can set one bidder's parameters and see the buy-now and wait
   prospects move, including where they cross.
2. The reader can see, explicitly, that the opponents are a distribution rather
   than agents, and can change that distribution.
3. The reader can reproduce the published figure's comparison — simulated
   against observed winning-bid distributions — live, for both clock
   conditions.
4. The reader can see what the published fit required, including the narrowed
   start-price range the paper admits to (`paper/Revision2/Manuscript.tex:382`).
5. The reader can run the M1 alternative and see why it is interesting.
6. Everything runs client-side in plain ES modules. No webR, no wasm.

## Non-goals

- No parameter estimation, no likelihood, no fitting in the browser. The
  published model was hand-tuned by grid sweep and has no objective function;
  the page says so rather than implying otherwise.
- No model comparison or model selection.
- No reproduction of the paper's inferential statistics (the Bayes-factor null
  tests of step rate and volatility). Those belong to the summary page.
- No second walkthrough for the SBI work. M1 appears here as a direction.
- No note on the page about the three places the paper's printed equations
  differ from the code that produced its figures. Decided: the page follows the
  code silently. The paper is the paper.

## Anti-goals

Things that would make this a failure even if it shipped and worked:

- **Presenting the 2020 model as fitted.** It is a sufficiency proof — "capable
  of generating bidding patterns similar to those observed ... at least for some
  parameter combinations" (`Manuscript.tex:380`). A page that lets the reader
  slide parameters until the curves match, and leaves them thinking that is what
  fitting means, has taught the wrong lesson.
- **Presenting the independence result as a finding.** The win-share result on
  `sbi-model-family` is unpublished, venue-undecided, and its write-up still
  carries `[VERIFY:]` markers. On this page it is the motivation for a
  direction, phrased as such.
- **Widgets the reader cannot connect to a quantity in the model.** The site's
  stated rule is that the widgets are the evidence; a decorative animation of a
  falling price that is not the actual simulated clock fails it.
- **A page that needs the paper open beside it to follow.**

## Constraints

- **Site contract.** One project URL per project; the walkthrough is a second,
  separate URL (`docs/superpowers/plans/2026-12-05-walkthroughs-beside-summaries.md`).
  Nav stays at five items. `WALKTHROUGH_PAGES` (`scripts/build_site.py:32-33`)
  is the only place the source file and URL are named.
- **Budget.** `WORK.md:29` — "a hand-written page is only for a project the
  reader has to operate, and there will be two or three ever." This is the
  third and, on that rule, the last.
- **Page markers**, all hard-failed at `scripts/build_site.py:420-423`:
  `<!-- site-metadata -->`, `<div id="nav-placeholder"></div>`,
  `<div id="footer-placeholder"></div>`. Plus one `</head>`, a `.skip-link` to
  `#main-content`, and `<body data-page="...">` matching a `data-nav` value.
- **Tests.** Exactly one `h1`; no `pageerror`; `scrollWidth <= innerWidth` at
  1280px *and* 390px (`tests/core-pages.cjs:79-84`). The new route must be
  added to the array at `tests/core-pages.cjs:71-72`.
- **Accessibility by construction**, as on the existing pages: `role="img"` plus
  `aria-label` on every canvas, `role="group"` on control clusters, dark mode
  via `@media (prefers-color-scheme: dark) { body:not(.light-mode) … }`,
  `prefers-reduced-motion` honoured for the animated clock.
- **CSP.** `/walkthroughs/*` already carries a looser response-headers policy
  for webR's sake; a plain-JS page needs nothing added. Note that
  `python -m http.server` sends no CSP, so local passes prove nothing here.
- **Prerequisite already met.** `dutch-auction` is in
  `data/projects-index.json:18` with `data/projects/dutch-auction/meta.json`
  and `content.md` present, the latter already carrying the public-engagement
  item (the 2021 *The Conversation* piece) that the close can link to.
- **Do not confuse this with the experiment demos.** `dutch-auction` is
  deliberately excluded from `DEMO_SCRIPTS` for want of a fidelity diff, and a
  build test enforces that exclusion (`WORK.md:14`). A walkthrough is a
  different mechanism and must not register a demo.

## Approaches

Three were considered and two dropped.

| Approach | Shape | Why not chosen |
|---|---|---|
| **A — one page, both models live** (chosen) | Published model as the body; M1's three-player race live in a closing future-directions section | — |
| B — published live, M1 static | M1 and the win-share comparison as figures plus prose from precomputed JSON | Cheaper, but makes the novel part an assertion. Against the site's own "the widgets are the evidence". |
| C — two pages | A walkthrough each for the paper and the SBI methods | Breaks the one-URL-per-project rule and the two-or-three budget, and splits the two models at the hinge that connects them. |
| D — M1 first, published second | Simple mechanism first, published model as the historical answer | Easier to follow cold, but leads a public page with unpublished work. Rejected by Murray. |

A costs the most to build and maintain: two independent JS engines on one page,
and the longest page in the set. It was chosen because the alternative is the
part a reader would otherwise have to take on trust.

## The page

Section order follows the melanoma page's shape: sticky rail, hook, body,
limits, next, close.

```
┌─ nav ──────────────────────────────────────────────────────┐
├─ rail: Bid · One bidder · The opponents · Three in a room ·
│        What the fit needed · Another way                   │
│                                                            │
│  h1  Bidding against a falling price                       │
│      [ ████ $112 ────────────────────► $0  ]  [ BID ]      │
│      You bid at $71. Two model opponents bid at $64, $58.  │
│      You won 2 of 3. Real triads' winning bids: mean $57.  │
│                                                            │
│  h2  What one bidder is deciding                           │
│      ┌──────────────┐  V_initial  [──●───]  1.27           │
│      │ buy now  ╱   │  clock      (•) fast ( ) slow        │
│      │ wait   ╳     │                                      │
│      │      ╱   ╲   │  "They cross at step 43 — $48."      │
│      └──────────────┘                                      │
│                                                            │
│  h2  Where the other two bidders go          ← the hinge   │
│      ┌──────────────┐  Opp_mean  [───●──]  2.01 s          │
│      │ F(t) ╱───    │  Opp_sd    [──●───]  0.97            │
│      │     ╱        │                                      │
│      │ r=1-(1-ΔF)²  │  This is a belief, not two players.  │
│      └──────────────┘  It is i.i.d., never updated, and     │
│                        does not integrate to 1.            │
│                                                            │
│  h2  Three of them in a room                               │
│      ┌──────────────┐┌──────────────┐  sensitivity [─●──]  │
│      │ observed  ▁▄█││ ECDF    ╱─── │  clock (•)fast( )slow│
│      │ simulated ▁▃█││         ╱    │                      │
│      └──────────────┘└──────────────┘  1-(1-F)³            │
│                                                            │
│  h2  What the fit needed                                   │
│      start price  $50 [●────────●] $150                     │
│      ↑ the paper simulated $80–120 against an experiment    │
│        that ran $50–150. Widen it and watch.                │
│                                                            │
│  h2  Another way to do this                                │
│      r = (V/λ)^(1/α) · exp(σε)   three real players         │
│      ┌──────────────────────────┐  V_initial [──●──]        │
│      │ ●──── ●──── ●────  clock │  σ         [─●───]        │
│      │   ▲ first crossing wins  │  [ run 200 sessions ]     │
│      └──────────────────────────┘                           │
│      win-share spread:  yours ▌0.14    real triads ▌0.040   │
│                         most even possible ▌0.085           │
│                                                             │
│  h2  Paper, code and data                                   │
│      My role · Methods · Tools · ← back to the summary      │
└─────────────────────────────────────────────────────────────┘
```

### Section 1: the hook

A live descending clock the reader bids in with a key press, three trials,
against two opponents drawn from the published model. Their winning bids are
then placed against the real triads'. Mirrors melanoma's guess-and-be-scored
hook. The clock is the model's own clock
(`price_range["max"]-(price_range["max"]-price_range["min"])*(t/max_t)`,
`modelDataSim.R:61`), not a decorative animation.

### Section 2: one bidder

Value is anchored to the trial's start price: `V = V_initial · U(C(0))`
(`modelDataSim.R:110-111`), with `U(x) = x^α` for gains and `-λ(-x)^β` for
losses (`:76-80`). Plot the two prospects against price step — buy now
(`purchase_utilities`, `:126`) and wait (`:125`) — and mark the crossover.
Sliders: `V_initial`, clock condition. The fixed Tversky–Kahneman values
(α=β=0.88, λ=2.25, γ=0.61, δ=0.69, `:14-19`) are displayed as fixed, not as
sliders, because the paper fixed them.

### Section 3: the opponent distribution

Normal CDF over absolute auction time, `pnorm(t, Opp_mean, Opp_sd)`
(`:114`), with `Opp_mean = 2.01` and `Opp_sd = 0.97` taken from the
experimental data (`:40-41`). Both opponents share one distribution object
(`finish2 = finish1`, `:119`). Scoop risk is
`r = 1 - (1 - (F(t+dt) - F(t)))²` (`:65-69`), and it enters only the wait
branch, through the probability weighting `w(1-r)` (`:85-86`, applied `:124`).

The three assumptions get stated in plain words next to the figure: the belief
is over absolute time rather than time remaining; it is identical for both
opponents and never updated within or across trials; and it need not integrate
to one, which the paper defends as the bidder's belief that nobody else may bid
at all.

### Section 4: the group observable

Per-player bid density by hazard,
`buy_prob · exp(-cumsum(buy_prob)·dt) · dt` (`:131`), then the group
observable as the minimum over three, `1-(1-F)³` (`:171-172`). Two panels,
binned bid-price histogram and ECDF, simulated against observed, reproducing
`Exp1ModelComparison.png` live. Slider: softmax `sensitivity`, whose published
values differ by condition (2.1 fast, 0.3 slow, `:44`/`:50`). Clock toggle
switches both `dt` and the published parameter set.

The start-price mixture is deterministic rather than Monte Carlo. The published
figure comes from 1,000 trials at randomly sampled start prices
(`modelDataSim.R:25`, `:101`), so the plotted distribution is a mixture over
start price and the closed-form `1-(1-F)³` holds only at one. Rather than port
the sampler, evaluate the engine on a fixed grid of start prices across the
range and average the resulting densities, weighting uniformly. Same
distribution, no RNG, reproducible between reloads, and section 5's range
control then changes nothing but the grid's endpoints. Settle the grid
resolution against the owed R comparison; 41 points over $80–120 is the
starting guess.

### Section 5: the start-price range

A two-handled start-price range control over the start-price grid from section
4, with the simulated-versus-observed panels re-rendered beneath it.

It defaults to the model's $80–120 rather than the experiment's $50–150. The page
opens on the published fit, as published, and the reader widens it toward what
the experiment actually ran and watches the match degrade. Opening on the
degraded version would show a worse fit than the paper reports before the reader
knows why, which inverts the point of goal 4. The paper's own sentence is quoted
beside the control.

This is the page's honesty section and the bridge into the direction.

### Section 6: the M1 alternative

M1 from `sbi-model-family`: each player draws a private reservation price
`r = (V/λ)^(1/α)` with `V = V_initial · U(qty)`, acts on
`r · exp(σ·ε)`, and the falling clock's first crossing wins
(`sbi_model/src/models/m1_independent.py:456`). Free parameters are
`V_initial` and `σ` only; α and λ stay at the Tversky–Kahneman values
(`m1_independent.py:244`). Three players, no beliefs, no opponent model.

Each of the three players gets its own `(V_initial, σ)`, as the fitted model
does (`sbi_model/scripts/benchmark_ppc.py:222-225`). The reader does not set six
numbers: they set a shared pair plus a heterogeneity control that spreads
the three players around it. That control is what makes the closing widget work,
and it also explains the reference mark. At zero heterogeneity the players are
exchangeable, which is the most even independent race there can be, and the
win-share spread sits at 0.0852. Every other setting moves it up. So the
quantity the reader is trying to reach from above has a floor they cannot get
below, and the real triads are at 0.0397, underneath it.

The closing widget therefore plots the reader's win-share spread against two
marks: the real triads' 0.0397 and the 0.0852 floor
(`dutch-auction/WORK.md:55-80`). Framed as the open question the direction
exists to answer, with the status said out loud: unpublished, and being worked
on.

The M1 race must use the same trial count as those marks — 24 held-out trials
per session, 22 sessions — because `win_share_sd` shrinks as trials per session
grow, and a different count would silently invalidate both marks. The per-trial
`qty` and `start_price` come from the exported trial specs rather than being
invented in the browser.

The paper's own sentence closes the loop — "Constructing a suitable computer
competitor model is a serious challenge and is well out of the scope of the
current study" (`Manuscript.tex:117`).

## Implementation

### Files: msbensite (branch `main`, clean)

| Path | What |
|---|---|
| `dutch-auctions.html` | the page; source filename, topic-named, as with the other two |
| `js/dutch-auction/rail.js` | sticky section rail, modelled on `js/melanoma/rail.js` |
| `js/dutch-auction/prospect.js` | published-model engine; pure, no DOM |
| `js/dutch-auction/hook.js` | the live auction the reader bids in |
| `js/dutch-auction/one-bidder.js` | prospects and crossover figure |
| `js/dutch-auction/opponents.js` | opponent CDF and scoop risk |
| `js/dutch-auction/group.js` | group prediction against observed |
| `js/dutch-auction/limits.js` | start-price range widget |
| `js/dutch-auction/race.js` | M1 engine, the race, the win-share comparison |
| `assets/data/dutch-auction-bids.json` | Experiment 1 "Fixed" observed winning bid prices and start prices, by clock condition — the data behind the published figure, for sections 4 and 5 |
| `assets/data/dutch-auction-race.json` | Experiment 2 Multi-Group held-out trial specs (`qty`, `start_price`), the observed win-share spread 0.0397, and the 0.0852 floor — for section 6 |
| `css/style.css` | `da-` prefixed rules, as melanoma put its `mel-`/`btl-`/`ps-` rules there |
| `scripts/build_site.py` | add to `WALKTHROUGH_PAGES`, the eight modules to `WALKTHROUGH_SCRIPTS`, the two JSON files to `WALKTHROUGH_DATA` |
| `tests/core-pages.cjs:71-72` | add `/walkthroughs/dutch-auction.html` to the route array |
| `data/projects/dutch-auction/content.md` | one line pointing at the walkthrough, if the generated button is not enough |
| `WORK.md` | a line under the right stream |

Module shape follows `js/melanoma/*.js` exactly: side-effecting modules loaded
by `<script type="module" src>`, each guarding on its own mount id, no registry
and no shared helper, module-level `let state = null` holding `{els: {…}}`,
canvas built in a template string with `role="img"` and `aria-label`, sliders
wired with `addEventListener("input", …)` plus an explicit redraw.

The one deliberate departure: `prospect.js` and `race.js` are pure engines that
the widget modules import, because three sections share the published engine and
duplicating the step loop three times would guarantee drift. They export
functions and touch no DOM.

### Files: dutch-auction (branch `sbi-model-family`, clean)

| Path | What |
|---|---|
| `sbi_model/scripts/export_walkthrough_data.py` | writes the two JSON files from the project's own data |
| `WORK.md` | a line recording that the walkthrough exists and where the export script feeds |

Decided (my call): the export script lives in `dutch-auction` rather than
`msbensite`, because deriving the observed bids needs the project's own
participant lists and clock recovery (`sbi_model/src/config.py:31-37`,
`:49-62`), and msbensite should not learn those. It is the melanoma pattern —
data derived in the project, JSON committed to the site — not the IAT pattern,
since there is no R or wasm payload to keep in step.

### Known hazards in the port

The published forward pass is closed-form and vectorised; one loop over 101 or
11 price steps, then a running `cumsum` for hazard → density → CDF. Roughly 150
lines. Four things are known to be fiddly:

1. **Index alignment.** `gamble_EU` pairs utility at `t+dt` with the weight at
   `t`; both arrays are length n-1 (`modelDataSim.R:125-126`). Getting this
   off by one produces a plausible-looking wrong answer, not an error.
2. **Softmax overflow.** `exp(sensitivity · x)` with large negative `x`
   underflows; subtract the row max before exponentiating. The R code's
   `buy_prob[is.nan(buy_prob)] = 1` (`:130`) is load-bearing and needs an
   equivalent.
3. **The `dt` factor.** `buy_density` carries an extra `· steprate` (`:131`)
   that `model/ProspectModel.R:78` does not. Follow `modelDataSim.R`; it is
   what made the published figures.
4. **`pnorm`.** Needs an `erf`/`erfc` rational approximation, about 15 lines.
   The R version assigns nonzero mass to `t < 0`; keep that, since removing it
   changes the published behaviour.

Verification the builder owes, beyond the suite: the JS engine's per-player bid
density must match the R output at the published parameter values to within
plotting tolerance, for both clock conditions.

There is no usable reference on disk to match against. `model/ProspectModel.csv`
was written at the last simulated trial's randomly sampled start price, which
was neither recorded nor seeded. So the first step is to produce one: pin a
single start price, drop the RNG from the loop, rerun `modelDataSim.R`, and
commit the resulting per-step density as a reference CSV in `dutch-auction`.
Its `setwd` is a dead Windows path and will need fixing, and it wants tidyverse.
The JS comparison is then a fixed-input, fixed-output check that can live in the
test suite rather than a one-off a later session cannot reproduce.

## Left to the builder

- Exact widget layout within each section, and the canvas drawing itself.
- Whether the start-price control is a two-handled range or two inputs.
- How many sessions the M1 "run" button simulates, and whether it animates.
- The hook's trial count and whether the reader's own bids persist across
  sections.
- Whether the win-share floor is precomputed to JSON or computed live, if live
  turns out to be fast enough.
- All prose. Voice follows the two existing pages.

## Open, and not for the builder

The 2020 paper is open access and its data are on OSF, so shipping observed
winning bid prices raises no new question — flagged once here rather than
treated as a gate.
