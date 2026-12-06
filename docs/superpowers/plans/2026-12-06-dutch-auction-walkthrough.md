# Dutch Auction Walkthrough Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `/walkthroughs/dutch-auction.html`, a hand-written page that teaches the published 2020 Dutch-auction prospect-theory model as a model, and closes on the M1 three-player race as a direction.

**Architecture:** Two pure ES-module engines (`prospect.js`, `race.js`) that compute model quantities and touch no DOM, imported by seven side-effecting widget modules that each mount on their own element id. All observed data is precomputed to two JSON files by one export script in the `dutch-auction` repo. No webR, no wasm, no RNG in the published-model path.

**Tech Stack:** Vanilla ES modules, 2D canvas, `node --test` for engine tests, Playwright via `scripts/check_site.py` for page tests, Python 3 for the export script, R for one pinned reference file.

**Spec:** `docs/superpowers/specs/2026-12-06-dutch-auction-walkthrough-design.md`

## Global Constraints

- Project id `dutch-auction`; source file `dutch-auctions.html` at repo root; published URL `/walkthroughs/dutch-auction.html`.
- Page must carry `<!-- site-metadata -->`, `<div id="nav-placeholder"></div>`, `<div id="footer-placeholder"></div>`, exactly one `</head>`, a `.skip-link` to `#main-content`, and `<body data-page="research">`. All hard-failed at `scripts/build_site.py:420-423`.
- Exactly one `<h1>` on the page. No `pageerror` at 1280px or 390px. No horizontal overflow at either width (`tests/core-pages.cjs:79-84`).
- Every `<canvas>` carries `role="img"` and an `aria-label`. Every control cluster carries `role="group"`.
- Dark mode via `@media (prefers-color-scheme: dark) { body:not(.light-mode) … }`. `prefers-reduced-motion: reduce` must disable the clock animation without disabling the ability to bid.
- CSS class prefix `da-`, rules added to `css/style.css` alongside melanoma's.
- Fixed Tversky–Kahneman parameters, never exposed as controls: α = 0.88, β = 0.88, λ = 2.25, γ = 0.61, δ = 0.69 (`dutch-auction/model/modelDataSim.R:14-19`).
- Published condition parameters: fast `dt` = 0.05, `V_initial` = 1.27, `sensitivity` = 2.1; slow `dt` = 0.5, `V_initial` = 1.43, `sensitivity` = 0.3; both `Opp_mean` = 2.01, `Opp_sd` = 0.97; `max_t` = 5 (`modelDataSim.R:22`, `:38-41`, `:44`, `:50`, `:56`).
- Published start-price range $80–120; experiment's range $50–150 (`modelDataSim.R:31-32`, `Manuscript.tex:382`).
- `dutch-auction` must not be registered in `DEMO_SCRIPTS`; a build test enforces its exclusion.
- No parameter estimation, no fitting, no likelihood in the browser. No note on the page about the paper's printed-equation discrepancies.
- The M1 section is framed as an open direction, never as a finding.

## Review Focus

Five conditions the spec implies that no task's happy-path tests would reach. Each has its test assigned to the task that owns the code.

1. **Softmax underflow at extreme `sensitivity`.** `exp(c·x)` with `x ≈ -200` gives `0/0` and silently NaNs every curve downstream. The reader will drag the slider to its stop. Test in Task 3.
2. **Zero-width start-price range.** Both handles together gives a one-point grid, and a mean over zero width. Expected: a single valid density, not a division by zero. Test in Task 7.
3. **Tie on first crossing in the race.** At zero heterogeneity all three players share a threshold, and a tie-break that always prefers the lowest index would hand player 0 every win and corrupt `win_share_sd` in the one configuration the section's argument depends on. This repo has already shipped that bug once (`dutch-auction/WORK.md`, M4's `argmin` tie-break). Expected: ties broken uniformly at random. Test in Task 8.
4. **`V_initial` at its minimum, so the bidder never bids.** The density is empty, the ECDF has no support, and the canvas must draw an empty state rather than throw. Test in Task 3.
5. **Reduced motion with the hook.** When the clock animation is suppressed the reader must still be able to make and see a bid, or the page's opening widget is inert for those readers. Test in Task 9.

---

## Task 1: Export the observed data

**Files:**
- Create: `dutch-auction/sbi_model/scripts/export_walkthrough_data.py`
- Create: `dutch-auction/sbi_model/tests/test_export_walkthrough_data.py`
- Create (generated): `msbensite/assets/data/dutch-auction-bids.json`, `msbensite/assets/data/dutch-auction-race.json`

**Interfaces:**
- Consumes: nothing.
- Produces: the two JSON files. `dutch-auction-bids.json` is `{"experiment": "1-fixed", "conditions": {"fast": {...}, "slow": {...}}}` where each condition is `{"winning_prices": [number], "start_prices": [number], "n_trials": int}`. `dutch-auction-race.json` is `{"experiment": "2-multi-group", "n_sessions": int, "trials_per_session": int, "trial_specs": [{"qty": number, "start_price": number}], "observed_win_share_sd": number, "null": {"mean": number, "sd": number, "p01": number, "n_boot": int, "sds_below": number}}`.

- [ ] **Step 1: Write the failing test**

```python
def test_bids_json_has_both_clock_conditions_from_experiment_one():
    data = json.loads((OUT_DIR / "dutch-auction-bids.json").read_text())
    assert data["experiment"] == "1-fixed"
    for clock in ("fast", "slow"):
        cond = data["conditions"][clock]
        assert len(cond["winning_prices"]) == cond["n_trials"]
        assert len(cond["start_prices"]) == cond["n_trials"]
        assert all(0 <= p <= 150 for p in cond["winning_prices"])
        assert all(50 <= p <= 150 for p in cond["start_prices"])

def test_race_json_pins_the_published_benchmark_numbers():
    data = json.loads((OUT_DIR / "dutch-auction-race.json").read_text())
    assert data["experiment"] == "2-multi-group"
    assert data["n_sessions"] == 22
    assert data["trials_per_session"] == 24
    assert len(data["trial_specs"]) == 24
    assert data["observed_win_share_sd"] == pytest.approx(0.0396809, abs=1e-6)
    assert data["null"]["mean"] == pytest.approx(0.0851665, abs=1e-6)
    assert data["null"]["sd"] == pytest.approx(0.0094770, abs=1e-6)
    assert data["null"]["n_boot"] == 20000
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd dutch-auction/sbi_model && uv run pytest tests/test_export_walkthrough_data.py -v`
Expected: FAIL, the JSON files do not exist.

- [ ] **Step 3: Implement `export_walkthrough_data.py`**

One entry point, `main(out_dir: Path) -> None`, with `--out` defaulting to `../../msbensite/assets/data`.

The Experiment 1 side reads the four `data/Fixed {Com,Group} {Fast,Slow}.xlsx` workbooks. Take **Group** only, not Com: the published model figure is the human-triplet condition. Drop practice block 0. Winning price and start price per trial; recover the clock from `price` rather than the `step` column, which is corrupt (`sbi_model/src/config.py:31-37`).

The Experiment 2 side copies `observed`, `null_mean`, `null_sd`, `null_p01`, `n_boot` and `null_sds_below` verbatim out of `sbi_model/results/benchmark-ppc-45/independence_floor.json`, and reads the 24 held-out trial specs through the same config path the benchmark used, so the specs match the trials those numbers were computed on.

Round every exported float to 6 decimal places. Write with `indent=2` and a trailing newline so the diff is readable.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `cd dutch-auction/sbi_model && uv run pytest tests/test_export_walkthrough_data.py -v`
Expected: PASS.

- [ ] **Step 5: Confirm the suite is intact**

Run: `cd dutch-auction/sbi_model && uv run pytest -q`
Expected: the previously recorded 146 passed, 1 skipped, 2 xpassed, plus the two new tests.

- [ ] **Step 6: Commit, in both repos**

```bash
cd dutch-auction && git add sbi_model/scripts/export_walkthrough_data.py sbi_model/tests/test_export_walkthrough_data.py
git commit -m "feat: export observed bids and race benchmark for the walkthrough"
cd ../msbensite && git add assets/data/dutch-auction-bids.json assets/data/dutch-auction-race.json
git commit -m "data: observed Dutch auction bids and race benchmark"
```

---

## Task 2: Pin an R reference for the port check

**Files:**
- Create: `dutch-auction/model/export_reference.R`
- Create (generated): `dutch-auction/model/reference/prospect-density-reference.csv`
- Create: `dutch-auction/sbi_model/tests/test_prospect_reference.py`

**Interfaces:**
- Consumes: nothing.
- Produces: `prospect-density-reference.csv`, columns `clock,step,price,p_bid,density`, one row per price step, for both clock conditions at a **fixed** start price of $100 and the published parameters. Task 3 matches the JS engine against this file.

Nothing on disk can serve as this reference: `model/ProspectModel.csv` was written at the last simulated trial's randomly sampled start price, which was never recorded or seeded.

- [ ] **Step 1: Write the failing test**

```python
def test_reference_covers_both_clocks_at_the_published_step_counts():
    rows = list(csv.DictReader(REFERENCE.open()))
    fast = [r for r in rows if r["clock"] == "fast"]
    slow = [r for r in rows if r["clock"] == "slow"]
    assert len(fast) == 101 and len(slow) == 11
    assert all(float(r["price"]) <= 100.0 for r in rows)
    assert all(0.0 <= float(r["p_bid"]) <= 1.0 for r in rows)
    assert sum(float(r["density"]) for r in fast) <= 1.0 + 1e-9
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd dutch-auction/sbi_model && uv run pytest tests/test_prospect_reference.py -v`
Expected: FAIL, the reference CSV does not exist.

- [ ] **Step 3: Write `export_reference.R`**

Copy the model body out of `model/modelDataSim.R` — the `cost`, `prob_scooped`, `U`, `w` and `softmax` definitions at `:61`-`:93` and the step block at `:123-132` — with three changes: no `setwd` (its Windows path is dead), the start price fixed at 100 instead of sampled, and no Monte Carlo loop. Keep the `· steprate` factor on `buy_density` (`:131`); `model/ProspectModel.R:78` omits it and is not what made the published figures. Keep `buy_prob[is.nan(buy_prob)] = 1` (`:130`). Write the CSV for both values of `dt`.

- [ ] **Step 4: Generate the reference and run the test**

Run: `cd dutch-auction && Rscript model/export_reference.R && cd sbi_model && uv run pytest tests/test_prospect_reference.py -v`
Expected: PASS. If `Rscript` is missing a package, install into the user library rather than changing the R used by other projects.

- [ ] **Step 5: Commit**

```bash
cd dutch-auction && git add model/export_reference.R model/reference/prospect-density-reference.csv sbi_model/tests/test_prospect_reference.py
git commit -m "test: pin a seedless R reference for the prospect model's step densities"
```

---

## Task 3: The published-model engine

**Files:**
- Create: `msbensite/js/dutch-auction/prospect.js`
- Create: `msbensite/tests/dutch-auction-engine.mjs`
- Modify: `msbensite/package.json` (add `test:engine`, chain it into `test`)

**Interfaces:**
- Consumes: `dutch-auction/model/reference/prospect-density-reference.csv`, read by the test only.
- Produces, all pure and DOM-free:
  - `CONDITIONS` — `{fast: {dt: 0.05, nSteps: 101, vInitial: 1.27, sensitivity: 2.1}, slow: {dt: 0.5, nSteps: 11, vInitial: 1.43, sensitivity: 0.3}}`
  - `FIXED` — `{alpha: 0.88, beta: 0.88, lambda: 2.25, gamma: 0.61, delta: 0.69, oppMean: 2.01, oppSd: 0.97, maxT: 5}`
  - `normalCdf(x: number, mean: number, sd: number) -> number`
  - `utility(x: number) -> number`
  - `weight(p: number, isGain: boolean) -> number`
  - `scoopRisk(t: number, dt: number, oppMean: number, oppSd: number) -> number`
  - `stepCurves({startPrice, clock, vInitial, sensitivity, oppMean, oppSd}) -> {prices: Float64Array, buyNow: Float64Array, wait: Float64Array, pBid: Float64Array, density: Float64Array, crossoverStep: number | null}`
  - `priceDistribution({clock, vInitial, sensitivity, oppMean, oppSd, minStart, maxStart, gridPoints}) -> {edges: Float64Array, groupDensity: Float64Array, groupEcdf: Float64Array}`

`priceDistribution` evaluates `stepCurves` on a uniform grid of `gridPoints` start prices between `minStart` and `maxStart`, averages the per-player densities with equal weight, and converts to the group observable with `1-(1-F)³`. No RNG anywhere: the published code's 1,000 random start prices are replaced by the deterministic grid.

- [ ] **Step 1: Write the failing tests**

Three helpers local to the test file: `referenceRows(clock)` parses the pinned CSV from Task 2 and returns the rows for that clock in step order; `publishedFor(clock)` returns `{vInitial, sensitivity, oppMean, oppSd}` at the published values for that condition; `raceData()` parses `assets/data/dutch-auction-race.json`. Task 8's test file needs the last of the three as well.

```js
test('step densities match the pinned R reference for both clocks', async () => {
  for (const clock of ['fast', 'slow']) {
    const ref = referenceRows(clock);
    const out = stepCurves({startPrice: 100, clock, ...publishedFor(clock)});
    assert.equal(out.density.length, ref.length);
    for (let i = 0; i < ref.length; i++) {
      assert.ok(Math.abs(out.density[i] - ref[i].density) < 1e-6, `${clock} step ${i}`);
      assert.ok(Math.abs(out.pBid[i] - ref[i].p_bid) < 1e-6, `${clock} step ${i}`);
    }
  }
});

test('normalCdf matches known values', () => {
  assert.ok(Math.abs(normalCdf(0, 0, 1) - 0.5) < 1e-9);
  assert.ok(Math.abs(normalCdf(1.96, 0, 1) - 0.975) < 1e-6);
  assert.ok(Math.abs(normalCdf(-1.96, 0, 1) - 0.025) < 1e-6);
});

test('the group observable is above the single-player cdf everywhere', () => {
  const out = priceDistribution({clock: 'fast', ...publishedFor('fast'),
    minStart: 80, maxStart: 120, gridPoints: 41});
  assert.ok(out.groupEcdf.every((v, i, a) => i === 0 || v >= a[i - 1]));
  assert.ok(out.groupEcdf[out.groupEcdf.length - 1] <= 1 + 1e-9);
});

// Review Focus 1
test('extreme sensitivity yields finite probabilities, not NaN', () => {
  for (const sensitivity of [0, 1e-6, 50, 1000]) {
    const out = stepCurves({startPrice: 100, clock: 'fast',
      ...publishedFor('fast'), sensitivity});
    assert.ok(out.pBid.every(Number.isFinite), `sensitivity ${sensitivity}`);
    assert.ok(out.density.every(v => Number.isFinite(v) && v >= 0));
  }
});

// Review Focus 4
test('a bidder who never bids gives an empty but valid density', () => {
  const out = stepCurves({startPrice: 100, clock: 'fast',
    ...publishedFor('fast'), vInitial: 0});
  assert.ok(out.density.every(Number.isFinite));
  assert.equal(out.crossoverStep, null);
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd msbensite && node --test tests/dutch-auction-engine.mjs`
Expected: FAIL, cannot resolve `js/dutch-auction/prospect.js`.

- [ ] **Step 3: Implement `prospect.js`**

The step loop follows `modelDataSim.R:123-132` in order: prices from the clock, `scoopRisk` per step, `utility(-price) + V`, `weight` on `1-r` with the gain branch chosen by the sign of the net utility, then the two prospects and the softmax.

Three things the signature does not determine:

- `gamble_EU` pairs the utility at step `t+dt` with the weight at step `t` (`:125-126`). Both arrays are one shorter than `prices`. Off by one here produces a plausible wrong answer rather than an error.
- Subtract the row maximum before exponentiating in the softmax. The R code relies on `buy_prob[is.nan(buy_prob)] = 1` (`:130`) to clean up the overflow; reproduce that behaviour after the shift.
- `density[i] = pBid[i] · exp(-cumsum(pBid)[i] · dt) · dt`, with the `dt` factor (`:131`).

`crossoverStep` is the first index where `buyNow >= wait`, or `null`.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd msbensite && node --test tests/dutch-auction-engine.mjs`
Expected: PASS, all five tests.

- [ ] **Step 5: Wire the runner in**

Add `"test:engine": "node --test tests/dutch-auction-engine.mjs"` to `package.json`, and insert `npm run test:engine` into the `test` chain after `test:demos`.

Run: `npm test`
Expected: the full chain passes, including the new engine tests.

- [ ] **Step 6: Commit**

```bash
git add js/dutch-auction/prospect.js tests/dutch-auction-engine.mjs package.json
git commit -m "feat: port the published prospect-theory model to JS, checked against R"
```

---

## Task 4: The page skeleton, the rail, and the build route

**Files:**
- Create: `msbensite/dutch-auctions.html`
- Create: `msbensite/js/dutch-auction/rail.js`
- Modify: `msbensite/scripts/build_site.py:32-44`
- Modify: `msbensite/tests/core-pages.cjs:71-72`
- Modify: `msbensite/tests/test_build_site.py`
- Modify: `msbensite/css/style.css`

**Interfaces:**
- Consumes: nothing.
- Produces: the six mount points later tasks attach to, in page order — `#da-hook-mount`, `#da-one-bidder-mount`, `#da-opponents-mount`, `#da-group-mount`, `#da-limits-mount`, `#da-race-mount` — and the six section ids the rail links to: `#hook`, `#one-bidder`, `#opponents`, `#group`, `#limits`, `#another-way`, plus `#close`.

- [ ] **Step 1: Write the failing tests**

Add the route to the array at `tests/core-pages.cjs:71-72`:

```js
.concat(['/walkthroughs/melanoma-features.html', '/walkthroughs/implicit-attitudes.html',
         '/walkthroughs/dutch-auction.html']);
```

And in `tests/test_build_site.py`:

```python
def test_dutch_auction_walkthrough_is_published_and_is_not_a_demo(self):
    self.assertIn('dutch-auction', build_site.WALKTHROUGH_PAGES)
    out = self.dist / 'walkthroughs' / 'dutch-auction.html'
    self.assertTrue(out.exists())
    self.assertEqual(out.read_text().count('<h1'), 1)
    self.assertNotIn('dutch-auction', ' '.join(build_site.DEMO_SCRIPTS))

def test_dutch_auction_summary_and_walkthrough_cross_link(self):
    summary = (self.dist / 'projects' / 'dutch-auction.html').read_text()
    self.assertIn('/walkthroughs/dutch-auction.html', summary)
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd msbensite && python3 -m unittest discover -s tests -p 'test_build_site.py' -v`
Expected: FAIL on the missing `WALKTHROUGH_PAGES` key.

- [ ] **Step 3: Write the page and register it**

`dutch-auctions.html` carries the three required markers, one `<h1>` ("Bidding against a falling price"), the skip link to `#main-content`, `<body data-page="research">`, the seven sections above with headings and empty mount divs, a `<nav class="da-rail">`, and a `#close` section with the My role / Methods / Tools pattern from `melanoma-perception.html` plus a back-link to `/projects/dutch-auction.html`. Prose placeholders are fine at this stage; Task 10 writes the prose.

In `build_site.py`, add `'dutch-auction': 'dutch-auctions.html'` to `WALKTHROUGH_PAGES`, the two JSON files to `WALKTHROUGH_DATA`, and these nine modules to `WALKTHROUGH_SCRIPTS`: `dutch-auction/rail.js`, `prospect.js`, `race.js`, `hook.js`, `one-bidder.js`, `opponents.js`, `group.js`, `limits.js`, `race-widget.js`.

That is one more than the spec's file table, which folded M1's engine and its widget into a single `race.js`. They are split here for the same reason the spec splits `prospect.js` from its three consumers: the engine is testable without a DOM and the widget is not.

The whole list goes in now, though seven of the files arrive in later tasks, because `validate()` resolves every `src` against `dist/` and a module the page references but the list omits fails the build. Create the seven as one-line no-op stubs here.

`rail.js` follows `js/melanoma/rail.js`: observe the sections, mark the active link, guard on its own mount.

- [ ] **Step 4: Run the build and the tests**

Run: `npm run build && npm test`
Expected: build passes its own count, the new Python tests pass, and `/walkthroughs/dutch-auction.html` returns 200 with one `h1` and no overflow at 1280 and 390.

- [ ] **Step 5: Commit**

```bash
git add dutch-auctions.html js/dutch-auction/ scripts/build_site.py tests/core-pages.cjs tests/test_build_site.py css/style.css
git commit -m "feat: publish the Dutch auction walkthrough skeleton and its route"
```

---

## Task 5: Section 2, one bidder

**Files:**
- Create: `msbensite/js/dutch-auction/one-bidder.js`
- Modify: `msbensite/css/style.css`

**Interfaces:**
- Consumes: `stepCurves`, `CONDITIONS`, `FIXED` from `prospect.js`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Build the widget**

Mounts on `#da-one-bidder-mount`. One canvas plotting `buyNow` and `wait` against price step with the crossover marked, a `V_initial` range input (0.5 to 2.5, step 0.01, default per condition), and a fast/slow radio pair in a `role="group"`. The fixed Tversky–Kahneman values are displayed as read-only text, labelled as fixed by the paper, never as controls.

The readout under the canvas states the crossover in both units: step index and dollars. When `crossoverStep` is `null` it says the bidder never prefers buying, rather than drawing nothing.

- [ ] **Step 2: Verify in the browser at both widths and both colour modes**

Run: `npm run build && python3 -m http.server -d dist 8311`
Check: curves redraw on input, no console errors, no overflow at 390px, contrast holds in dark mode.

- [ ] **Step 3: Run the suite**

Run: `npm test`
Expected: PASS, with no new `pageerror`.

- [ ] **Step 4: Commit**

```bash
git add js/dutch-auction/one-bidder.js css/style.css
git commit -m "feat: one-bidder prospects widget"
```

---

## Task 6: Section 3, the opponent distribution

**Files:**
- Create: `msbensite/js/dutch-auction/opponents.js`
- Modify: `msbensite/css/style.css`

**Interfaces:**
- Consumes: `normalCdf`, `scoopRisk`, `weight`, `CONDITIONS`, `FIXED` from `prospect.js`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Build the widget**

Mounts on `#da-opponents-mount`. Two stacked canvases sharing an x axis in seconds: the opponent CDF `normalCdf(t, oppMean, oppSd)`, and the per-step scoop risk `1-(1-ΔF)²`. Range inputs for `Opp_mean` (0.5 to 4.5) and `Opp_sd` (0.1 to 2.0), defaults 2.01 and 0.97.

Beside the figure, three assumptions as plain statements, not hedges: the belief is over absolute auction time rather than time remaining; both opponents share one distribution and it is never updated within or across trials; and it does not integrate to one, which the paper defends as the bidder's belief that nobody else may bid at all. Show the total mass as a live number so the third statement is visible rather than asserted.

- [ ] **Step 2: Verify in the browser**

Check: mass readout changes with `Opp_sd`, both canvases redraw, no overflow at 390px.

- [ ] **Step 3: Run the suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add js/dutch-auction/opponents.js css/style.css
git commit -m "feat: opponent-distribution widget, with its assumptions stated"
```

---

## Task 7: Sections 4 and 5, the group observable and the start-price range

**Files:**
- Create: `msbensite/js/dutch-auction/group.js`
- Create: `msbensite/js/dutch-auction/limits.js`
- Modify: `msbensite/tests/dutch-auction-engine.mjs`
- Modify: `msbensite/css/style.css`

**Interfaces:**
- Consumes: `priceDistribution`, `CONDITIONS` from `prospect.js`; `assets/data/dutch-auction-bids.json`.
- Produces: nothing other tasks use.

Both sections render the same two panels from the same engine call, so they share one draw path. `group.js` owns it and `limits.js` drives it with different grid endpoints.

- [ ] **Step 1: Write the failing test**

```js
// Review Focus 2
test('a zero-width start-price range gives one valid density', () => {
  const out = priceDistribution({clock: 'fast', ...publishedFor('fast'),
    minStart: 100, maxStart: 100, gridPoints: 41});
  assert.ok(out.groupDensity.every(Number.isFinite));
  assert.ok(out.groupEcdf.every(Number.isFinite));
  const single = priceDistribution({clock: 'fast', ...publishedFor('fast'),
    minStart: 100, maxStart: 100, gridPoints: 1});
  assert.ok(out.groupEcdf.every((v, i) => Math.abs(v - single.groupEcdf[i]) < 1e-9));
});
```

- [ ] **Step 2: Run it and confirm it fails or passes**

Run: `cd msbensite && node --test tests/dutch-auction-engine.mjs`
If it already passes, the guard is already in `priceDistribution` — leave the test in place as a regression pin and say so in the commit.

- [ ] **Step 3: Build the group widget**

Mounts on `#da-group-mount`. Left canvas, winning-bid histogram in $10 bins from $0 to $150, simulated against observed from `dutch-auction-bids.json`. Right canvas, the two ECDFs. A `sensitivity` range input and a fast/slow toggle that switches `dt`, `V_initial` and `sensitivity` together to the published pair for that condition. Label the observed series as Experiment 1, the fixed-quantity condition, so it cannot be confused with the Experiment 2 data in Task 8.

Default grid: 41 points over $80–120.

- [ ] **Step 4: Build the limits widget**

Mounts on `#da-limits-mount`. A two-handled range control over $50–150, defaulting to **$80–120**, re-rendering the same two panels beneath it. Quote `Manuscript.tex:382` beside the control. Opening at the wide range is wrong: the page shows the published fit first, then what it cost.

- [ ] **Step 5: Verify in the browser**

Check: at the default the simulated and observed curves agree about as well as `Exp1ModelComparison.png`; widening to $50–150 visibly degrades the match; both handles together does not blank the panels.

- [ ] **Step 6: Run the suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add js/dutch-auction/group.js js/dutch-auction/limits.js tests/dutch-auction-engine.mjs css/style.css
git commit -m "feat: group observable and start-price range widgets"
```

---

## Task 8: The M1 race engine

**Files:**
- Create: `msbensite/js/dutch-auction/race.js`
- Create: `msbensite/tests/dutch-auction-race.mjs`
- Modify: `msbensite/package.json`

**Interfaces:**
- Consumes: `FIXED` from `prospect.js`; `assets/data/dutch-auction-race.json`.
- Produces:
  - `reservationPrice({vInitial, qty, alpha, lambda}) -> number`
  - `drawPlayers({vInitial, sigma, heterogeneity, rng}) -> [{vInitial, sigma}, …]` — three players, spread around the shared pair by `heterogeneity`; at `heterogeneity === 0` all three are identical
  - `simulateTrial({players, qty, startPrice, nSteps, rng}) -> {winner: number, price: number}`
  - `simulateSessions({vInitial, sigma, heterogeneity, trialSpecs, nSessions, rng}) -> {winShareSd: number, perSession: Float64Array}`
  - `mulberry32(seed) -> () => number`

`winShareSd` is, per session, the standard deviation across the three players' win shares over that session's trials, then the mean across sessions. That is the statistic `independence_floor.json` calls `mean win_share_sd`.

`simulateSessions` takes the population rather than one triad, and calls `drawPlayers` once per session. Each of the benchmark's 22 sessions is a different triad, so reusing one triad across all of them would measure trial noise instead of the between-player spread the statistic is about. At `heterogeneity === 0` every session's triad is identical, which is exactly the null the benchmark bootstrapped.

- [ ] **Step 1: Write the failing tests**

```js
// Review Focus 3
test('identical players win equally often, so ties are broken at random', () => {
  const rng = mulberry32(7);
  const players = drawPlayers({vInitial: 1.0, sigma: 0.2, heterogeneity: 0, rng});
  assert.deepEqual(players[0], players[1]);
  const wins = [0, 0, 0];
  for (let i = 0; i < 30000; i++) {
    wins[simulateTrial({players, qty: 100, startPrice: 100, nSteps: 101, rng}).winner]++;
  }
  for (const w of wins) assert.ok(Math.abs(w / 30000 - 1 / 3) < 0.02, wins.join(','));
});

test('zero heterogeneity reproduces the published null mean', () => {
  const out = simulateSessions({vInitial: 1.0, sigma: 0.2, heterogeneity: 0,
    trialSpecs: raceData().trial_specs, nSessions: 200, rng: mulberry32(1)});
  assert.ok(Math.abs(out.winShareSd - raceData().null.mean) < 0.01, String(out.winShareSd));
});

test('heterogeneity only ever raises the win-share spread', () => {
  let previous = 0;
  for (const heterogeneity of [0, 0.1, 0.3, 0.6, 1.0]) {
    const out = simulateSessions({vInitial: 1.0, sigma: 0.2, heterogeneity,
      trialSpecs: raceData().trial_specs, nSessions: 200, rng: mulberry32(3)});
    assert.ok(out.winShareSd >= previous - 0.01, `${heterogeneity}: ${out.winShareSd}`);
    previous = out.winShareSd;
  }
});

test('the observed spread lies below every reachable setting', () => {
  assert.ok(raceData().observed_win_share_sd < raceData().null.p01);
});
```

The second test is the section's whole argument: if zero heterogeneity does not land near 0.0852 the port is wrong, not the benchmark.

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd msbensite && node --test tests/dutch-auction-race.mjs`
Expected: FAIL, cannot resolve `js/dutch-auction/race.js`.

- [ ] **Step 3: Implement `race.js`**

Follow `dutch-auction/sbi_model/src/models/m1_independent.py:456` and its vectorised twin at `:571`. Each player draws `V = vInitial · U(qty)`, takes `r = (V/λ)^(1/α)`, and acts on `r · exp(σ·ε)` with `ε` standard normal. The falling clock's first crossing wins, so on a discretised clock the winner is the player with the highest realised threshold.

Two things the signatures leave open. Ties must be broken by a uniform draw over the tied set, not by index — `heterogeneity === 0` is the configuration the section's argument rests on, and an index tie-break would hand every win to player 0. And `heterogeneity` spreads the three players multiplicatively around the shared `vInitial`, as equally spaced quantiles rather than random draws, so the control is reproducible between renders.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd msbensite && node --test tests/dutch-auction-race.mjs`
Expected: PASS, all four.

- [ ] **Step 5: Add the runner and run the suite**

Extend `test:engine` to cover both engine files. Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add js/dutch-auction/race.js tests/dutch-auction-race.mjs package.json
git commit -m "feat: port M1's three-player race, pinned to the published null mean"
```

---

## Task 9: Section 1, the hook, and section 6, the race widget

**Files:**
- Create: `msbensite/js/dutch-auction/hook.js`
- Create: `msbensite/js/dutch-auction/race-widget.js`
- Modify: `msbensite/scripts/build_site.py` (register `race-widget.js` if the stub list named it otherwise)
- Modify: `msbensite/css/style.css`

**Interfaces:**
- Consumes: `stepCurves`, `CONDITIONS` from `prospect.js`; `drawPlayers`, `simulateSessions`, `mulberry32` from `race.js`; both JSON files.
- Produces: nothing other tasks use.

- [ ] **Step 1: Build the hook**

Mounts on `#da-hook-mount`. Three trials. A descending price drawn on canvas from the model's own clock, `startPrice - startPrice·(t/5)` (`modelDataSim.R:61`), a Bid button that also responds to the space key, and two opponents whose bid times are drawn from the published model's density for that condition. After three trials, the reader's winning bids are placed against the observed Experiment 1 mean.

Under `prefers-reduced-motion: reduce`, replace the animation with a stepped readout that advances on a timer the reader can still bid against, and keep the Bid button live. The widget must not become unusable, only unanimated.

- [ ] **Step 2: Build the race widget**

Mounts on `#da-race-mount`. A shared `V_initial` input, a `σ` input, a heterogeneity input, and a run button that simulates the exported 24-trial, 22-session design. The result is plotted against the null distribution from `dutch-auction-race.json` — its mean, ±1 sd and 1st percentile as a band, not a single line — with the observed 0.0397 marked below it.

Label the simulated and observed series as Experiment 2, the Multi-Group condition. State in the copy that this is unpublished work in progress, and that the question is open.

- [ ] **Step 3: Pin reduced motion with a scripted check (Review Focus 5)**

Add to `tests/core-pages.cjs`, in the walkthrough test's style:

```js
test('the Dutch auction hook is operable under reduced motion', async t => {
  const page = await pageFor(t, {reducedMotion: 'reduce'});
  await page.goto(`${base}/walkthroughs/dutch-auction.html`);
  await page.locator('#da-hook-mount button', {hasText: 'Bid'}).click();
  await assert.doesNotReject(
    page.locator('#da-hook-mount [aria-live]').getByText(/\$\d/).waitFor({timeout: 5000}));
});
```

If `pageFor` does not accept context options, extend it rather than opening a second browser.

Run: `npm test`
Expected: PASS. A bid must register and be reported when the animation is suppressed.

- [ ] **Step 4: Verify the rest in the browser**

Run: `npm run build && python3 -m http.server -d dist 8311`
Check the race widget: heterogeneity at zero lands in the null band, and no setting reaches the observed mark.

- [ ] **Step 5: Commit**

```bash
git add js/dutch-auction/hook.js js/dutch-auction/race-widget.js tests/core-pages.cjs scripts/build_site.py css/style.css
git commit -m "feat: the bidding hook and the M1 race widget"
```

---

## Task 10: Prose, the close, and the deploy gate

**Files:**
- Modify: `msbensite/dutch-auctions.html`
- Modify: `msbensite/data/projects/dutch-auction/content.md`
- Modify: `msbensite/WORK.md`

- [ ] **Step 1: Write the prose**

Replace every placeholder. Voice follows `melanoma-perception.html` and `implicit-attitudes.html`. Four things the prose must get right, because they are the page's anti-goals:

- The 2020 model is a sufficiency proof, hand-tuned, with no objective function. Say so where the reader first touches a slider, so sliding to a match is not mistaken for fitting.
- Every widget names the quantity in the model it draws.
- The M1 section is a direction with an open question, not a result.
- The close credits the paper, links the OSF deposit, links back to `/projects/dutch-auction.html`, and links the 2021 *The Conversation* piece already recorded in `content.md`.

Headings are plain noun phrases.

- [ ] **Step 2: Add the cross-link and the work entry**

`content.md` gets a line pointing at the walkthrough; `WORK.md`'s `build` stream entry moves to `[x]` with the date, and `## Now` gains a line.

- [ ] **Step 3: Run the full suite and the lint**

Run: `npm test && agents-lint`
Expected: suite PASS, lint 0 errors.

- [ ] **Step 4: Render and check**

Check at 390, 1280 and 1600 in both colour modes: no overflow, contrast holds, every canvas has an `aria-label`, the rail tracks the sections.

- [ ] **Step 5: Commit**

```bash
git add dutch-auctions.html data/projects/dutch-auction/content.md WORK.md
git commit -m "feat: Dutch auction walkthrough prose and close"
```

- [ ] **Step 6: Deploy, then check the live URL**

Deploy as the repo normally does. Then open the live `/walkthroughs/dutch-auction.html` and confirm the widgets draw. A local `http.server` run proves nothing about CSP, and this exact gap once shipped an IAT page that rendered but never ran. This page needs no CSP change, which is itself the thing to confirm rather than assume.
