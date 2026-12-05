/*
 * Section 2a of the melanoma perception walkthrough: turning pairwise choices
 * into a measured scale.
 *
 * Two widgets live here, both self-contained:
 *
 *   mountScaleAnimation()  — comparisons arrive one at a time; each image's
 *                            estimated position settles and its uncertainty
 *                            shrinks.
 *   mountPowerSlider()     — "how many comparisons do we need?", driven by the
 *                            study's own simulation results.
 *
 * Everything numeric here comes from one of two places, and nothing is invented:
 *
 *   - The eight latent strengths are the study's published asymmetry estimates
 *     for eight of its own images, read from
 *     melanoma-identification/pwc/data/estimates/btl_cv_data.csv (column
 *     pi_sym). Those are the fitted logistic-regression coefficients, i.e.
 *     log(pi) on the model's own scale, from 41,750 comparisons.
 *   - The slider table is the simulation in
 *     melanoma-identification/pwc/btl_sim/, summarised over its 100 runs per
 *     cell for the 10,000-image pool.
 *
 * Image licensing: the eight photographs are from the set already published on
 * this site for the mel-features demo — CC-0 and CC-BY only, provenance in
 * assets/images/demos/mel-features/manifest.json. The study's 7,107 CC-BY-NC
 * images are excluded absolutely.
 *
 * Deliberately linear: data, then the model, then each widget's render and
 * update, then boot. No shared abstraction between the two widgets.
 */

const IMAGE_ROOT = "/assets/images/demos/mel-features/";

/*
 * Eight images spanning the study's asymmetry scale, with the study's own
 * estimate for each. `mal` is the biopsy outcome, carried only so the captions
 * can be honest that these are archival images with known outcomes.
 *
 * [isic id, study asymmetry estimate (log strength), malignant]
 */
const IMAGES = [
  ["ISIC_0000306", -1.239, true],
  ["ISIC_0047008", -0.619, true],
  ["ISIC_0046597", -0.496, true],
  ["ISIC_0014925", -0.132, false],
  ["ISIC_0009939", 0.051, false],
  ["ISIC_0011127", 0.303, false],
  ["ISIC_0010874", 0.758, false],
  ["ISIC_0011697", 1.229, true],
];

/*
 * BTL strengths are identified only up to an additive constant on the log
 * scale, so both the study values and our estimates are centred on their own
 * mean before anything is drawn. Without this the two are not comparable.
 */
const TRUE_MEAN = IMAGES.reduce((sum, img) => sum + img[1], 0) / IMAGES.length;
const TRUTH = IMAGES.map((img) => img[1] - TRUE_MEAN);

const N = IMAGES.length;

// Axis limits for the scale track, wide enough to hold the truth plus error bars.
const AXIS_MIN = -2.2;
const AXIS_MAX = 2.2;

/*
 * Half a win and half a loss on each pair that has been compared at all. This
 * keeps the estimate finite in the first few seconds, when an image that has
 * won everything would otherwise sit at infinity.
 *
 * It is added once per pair, not once per comparison, so its weight stays
 * fixed while the data grow and the shrinkage washes out. Adding it per
 * comparison would hold the scale permanently compressed towards zero.
 *
 * The study needs no such nudge: it has 41,750 comparisons per feature.
 */
const PRIOR = 0.5;

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

const logistic = (x) => 1 / (1 + Math.exp(-x));

/*
 * Maximum-likelihood BTL strengths by the standard MM (minorise-maximise)
 * iteration on the ratio scale,
 *
 *     pi_i  <-  w_i / sum_j ( n_ij / (pi_i + pi_j) )
 *
 * then reported as log(pi) centred on zero. This converges to the same
 * estimate as the logistic regression the study runs; it is just cheap enough
 * to redo every frame for eight images.
 */
function fitStrengths(rawWins, rawCount) {
  // Apply the prior once per compared pair, leaving the tallies untouched.
  const wins = Float64Array.from(rawWins);
  const pairCount = rawCount.map((row) => Float64Array.from(row));
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (i === j || rawCount[i][j] === 0) continue;
      wins[i] += PRIOR;
      pairCount[i][j] += 2 * PRIOR;
    }
  }

  let pi = new Float64Array(N).fill(1);

  for (let step = 0; step < 200; step++) {
    const next = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let denom = 0;
      for (let j = 0; j < N; j++) {
        if (i === j || pairCount[i][j] === 0) continue;
        denom += pairCount[i][j] / (pi[i] + pi[j]);
      }
      next[i] = denom > 0 ? wins[i] / denom : pi[i];
    }
    for (let i = 0; i < N; i++) if (!(next[i] > 0)) next[i] = 1e-9;
    pi = next;
  }

  const theta = Array.from(pi, (v) => Math.log(v));
  const mean = theta.reduce((a, b) => a + b, 0) / N;
  return theta.map((v) => v - mean);
}

/*
 * Standard errors from the Fisher information of the logistic model,
 *
 *     I = sum_pairs n_ij * p_ij * (1 - p_ij) * (e_i - e_j)(e_i - e_j)'
 *
 * I is rank n-1: the data cannot pin down the overall level, only differences.
 * Under the sum-to-zero constraint we use to display the scale, the covariance
 * is the Moore-Penrose pseudo-inverse of I, which for a null space of exactly
 * the all-ones vector equals inv(I + J/n) - J/n with J the all-ones matrix.
 * That identity is what the code below uses, so the bars are the model's real
 * uncertainty rather than a stand-in for it.
 */
function standardErrors(theta, pairCount) {
  const info = Array.from({ length: N }, () => new Float64Array(N));

  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const n = pairCount[i][j];
      if (n === 0) continue;
      const p = logistic(theta[i] - theta[j]);
      const w = n * p * (1 - p);
      info[i][i] += w;
      info[j][j] += w;
      info[i][j] -= w;
      info[j][i] -= w;
    }
  }

  // Add J/n, plus a whisker of ridge so a near-singular matrix cannot blow up.
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) info[i][j] += 1 / N;
    info[i][i] += 1e-9;
  }

  const inverse = invert(info);
  if (!inverse) return new Array(N).fill(null);

  return inverse.map((row, i) => {
    const variance = row[i] - 1 / N;
    return variance > 0 ? Math.sqrt(variance) : null;
  });
}

/* Gauss-Jordan with partial pivoting. Eight by eight, so plainness wins. */
function invert(matrix) {
  const a = matrix.map((row) => Array.from(row));
  const out = Array.from({ length: N }, (_, i) =>
    Array.from({ length: N }, (_, j) => (i === j ? 1 : 0)),
  );

  for (let col = 0; col < N; col++) {
    let pivot = col;
    for (let row = col + 1; row < N; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [out[col], out[pivot]] = [out[pivot], out[col]];

    const scale = a[col][col];
    for (let j = 0; j < N; j++) {
      a[col][j] /= scale;
      out[col][j] /= scale;
    }
    for (let row = 0; row < N; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let j = 0; j < N; j++) {
        a[row][j] -= factor * a[col][j];
        out[row][j] -= factor * out[col][j];
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Widget 1: comparisons arriving
// ---------------------------------------------------------------------------

// Five comparisons a second. Faster than this strobes the pair of photographs.
const PACE_MS = 200;
const JUMP_TO = 500;

let anim = null;

function animationMarkup() {
  const rows = IMAGES.map(([id, , mal], i) => {
    const label = mal ? "melanoma on biopsy" : "benign on biopsy";
    return `
      <div class="btl-row" id="btl-row-${i}">
        <img class="btl-thumb" src="${IMAGE_ROOT}${id}.jpg"
             alt="Lesion ${i + 1} of ${N}, ${label}" loading="lazy" />
        <div class="btl-track">
          <span class="btl-truth" id="btl-truth-${i}"></span>
          <span class="btl-bar" id="btl-bar-${i}"></span>
          <span class="btl-dot" id="btl-dot-${i}"></span>
        </div>
      </div>`;
  }).join("");

  return `
    <div class="btl-widget">
      <div class="btl-pair" aria-hidden="true">
        <img class="btl-pair-img" id="btl-pair-left" alt="" />
        <span class="btl-vs" id="btl-vs">vs</span>
        <img class="btl-pair-img" id="btl-pair-right" alt="" />
      </div>

      <p class="btl-model" id="btl-model">
        Press play to start sending comparisons in.
      </p>

      <svg class="btl-curve" viewBox="0 0 228 104" role="img"
           aria-label="The logistic choice curve the model assumes">
        <line x1="20" y1="80" x2="220" y2="80" class="btl-axis" />
        <line x1="20" y1="14" x2="20" y2="80" class="btl-axis" />
        <line x1="120" y1="14" x2="120" y2="80" class="btl-axis btl-axis-faint" />
        <line x1="20" y1="47" x2="220" y2="47" class="btl-axis btl-axis-faint" />
        <path id="btl-curve-path" class="btl-curve-path" />
        <circle id="btl-curve-dot" class="btl-curve-dot" r="3.5" cx="120" cy="47" />
        <text x="17" y="17" class="btl-curve-label" text-anchor="end">1</text>
        <text x="17" y="50" class="btl-curve-label" text-anchor="end">&frac12;</text>
        <text x="17" y="83" class="btl-curve-label" text-anchor="end">0</text>
        <text x="80" y="90" class="btl-curve-label" text-anchor="middle">&minus;2</text>
        <text x="120" y="90" class="btl-curve-label" text-anchor="middle">0</text>
        <text x="160" y="90" class="btl-curve-label" text-anchor="middle">+2</text>
        <text x="120" y="101" class="btl-curve-label" text-anchor="middle">difference in strength</text>
      </svg>
      <p class="btl-curve-caption">
        Up the side, the chance of picking the first image. Across, how much
        stronger it is. Equal strengths give a coin toss. This curve is the
        model's assumption and never moves. What the comparisons change is where
        each pair sits along it.
      </p>

      <div class="btl-scale" role="img" id="btl-scale"
           aria-label="Eight lesions on the estimated asymmetry scale">
        ${rows}
      </div>
      <p class="btl-axis-caption">
        <span>more symmetrical</span><span>more asymmetrical</span>
      </p>

      <div class="btl-controls">
        <button type="button" class="btl-btn" id="btl-play">Play</button>
        <button type="button" class="btl-btn btl-btn-quiet" id="btl-jump">Skip ahead</button>
        <button type="button" class="btl-btn btl-btn-quiet" id="btl-reset">Reset</button>
        <span class="btl-count" id="btl-count">0 comparisons</span>
      </div>

      <p class="btl-legend">
        The dot is the current estimate and the bar is one standard error either
        side. The grey line is where the study's own 41,750 comparisons put that
        image. Each pair here also gets half a win and half a loss added, which
        keeps the estimate finite before much data has arrived. The study needs
        no such nudge.
      </p>
    </div>`;
}

function resetAnimation() {
  anim.wins = new Float64Array(N);
  anim.pairCount = Array.from({ length: N }, () => new Float64Array(N));
  anim.seen = new Array(N).fill(0);
  anim.count = 0;
  anim.theta = new Array(N).fill(0);
  anim.ses = new Array(N).fill(null);
  anim.els.model.textContent = "Press play to start sending comparisons in.";
  anim.els.left.removeAttribute("src");
  anim.els.right.removeAttribute("src");
  anim.els.vs.textContent = "vs";
  anim.els.vs.className = "btl-vs";
  drawAnimation();
}

/*
 * One comparison. A pair is drawn uniformly at random, exactly as the study
 * drew its pairs, and the winner is sampled from the model's own choice rule
 * using the study's strengths. So the simulated observer is as noisy as the
 * model says a real one is.
 */
function recordComparison() {
  let i = Math.floor(Math.random() * N);
  let j = Math.floor(Math.random() * N);
  while (j === i) j = Math.floor(Math.random() * N);

  const pFirst = logistic(TRUTH[i] - TRUTH[j]);
  const firstWins = Math.random() < pFirst;

  anim.wins[firstWins ? i : j] += 1;
  anim.pairCount[i][j] += 1;
  anim.pairCount[j][i] += 1;
  anim.seen[i] += 1;
  anim.seen[j] += 1;
  anim.count += 1;

  return { i, j, pFirst, firstWins };
}

function refit() {
  anim.theta = fitStrengths(anim.wins, anim.pairCount);
  anim.ses = anim.seen.every((n) => n > 0)
    ? standardErrors(anim.theta, anim.pairCount)
    : new Array(N).fill(null);
}

function stepAnimation() {
  const { i, j, pFirst, firstWins } = recordComparison();
  refit();

  anim.els.left.src = IMAGE_ROOT + IMAGES[i][0] + ".jpg";
  anim.els.right.src = IMAGE_ROOT + IMAGES[j][0] + ".jpg";
  anim.els.vs.textContent = firstWins ? "◀ chosen" : "chosen ▶";
  anim.els.vs.className = "btl-vs btl-vs-" + (firstWins ? "left" : "right");

  anim.els.model.innerHTML =
    `The model gave the first image a <strong>${(pFirst * 100).toFixed(0)}%</strong> ` +
    `chance of being picked, from a strength difference of ` +
    `<strong>${(TRUTH[i] - TRUTH[j]).toFixed(2)}</strong>.`;

  drawCurvePoint(TRUTH[i] - TRUTH[j], pFirst);
  drawAnimation();
}

/*
 * Run a long stretch at once. Watching 500 comparisons arrive one at a time is
 * the point for the first few seconds and a waste of the visitor's after that,
 * so this jumps to the settled scale without pretending to animate it.
 */
function runAhead(target) {
  setPlaying(false);
  let last = null;
  while (anim.count < target) last = recordComparison();
  refit();

  // Show the last of the batch, so the pair on screen is one that was counted.
  if (last) {
    anim.els.left.src = IMAGE_ROOT + IMAGES[last.i][0] + ".jpg";
    anim.els.right.src = IMAGE_ROOT + IMAGES[last.j][0] + ".jpg";
    anim.els.vs.textContent = last.firstWins ? "◀ chosen" : "chosen ▶";
    anim.els.vs.className = "btl-vs btl-vs-" + (last.firstWins ? "left" : "right");
    drawCurvePoint(TRUTH[last.i] - TRUTH[last.j], last.pFirst);
  }

  anim.els.model.innerHTML =
    `After <strong>${anim.count}</strong> comparisons the estimates have ` +
    "settled onto the study's values and the error bars have closed up.";
  drawAnimation();
}

const toPercent = (value) =>
  ((value - AXIS_MIN) / (AXIS_MAX - AXIS_MIN)) * 100;

function drawAnimation() {
  anim.els.count.textContent =
    anim.count === 1 ? "1 comparison" : `${anim.count} comparisons`;

  for (let i = 0; i < N; i++) {
    const row = anim.els.rows[i];
    const dot = anim.els.dots[i];
    const bar = anim.els.bars[i];
    const placed = anim.seen[i] > 0;

    row.classList.toggle("btl-row-unplaced", !placed);
    anim.els.truths[i].style.left = `${toPercent(TRUTH[i])}%`;

    if (!placed) {
      dot.style.left = "50%";
      bar.style.left = "0%";
      bar.style.width = "100%";
      continue;
    }

    const centre = Math.max(AXIS_MIN, Math.min(AXIS_MAX, anim.theta[i]));
    dot.style.left = `${toPercent(centre)}%`;

    const se = anim.ses[i];
    if (se === null || !isFinite(se)) {
      bar.style.left = "0%";
      bar.style.width = "100%";
    } else {
      const low = Math.max(AXIS_MIN, anim.theta[i] - se);
      const high = Math.min(AXIS_MAX, anim.theta[i] + se);
      bar.style.left = `${toPercent(low)}%`;
      bar.style.width = `${Math.max(0.6, toPercent(high) - toPercent(low))}%`;
    }
  }
}

/* The logistic curve itself, drawn once, plus a marker that moves each step. */
function drawCurve() {
  const points = [];
  for (let k = 0; k <= 80; k++) {
    const delta = -5 + (10 * k) / 80;
    const x = 120 + (delta / 5) * 100;
    const y = 80 - logistic(delta) * 66;
    points.push(`${k === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  document.getElementById("btl-curve-path").setAttribute("d", points.join(" "));
}

function drawCurvePoint(delta, p) {
  const clamped = Math.max(-5, Math.min(5, delta));
  const dot = document.getElementById("btl-curve-dot");
  dot.setAttribute("cx", (120 + (clamped / 5) * 100).toFixed(1));
  dot.setAttribute("cy", (80 - p * 66).toFixed(1));
}

function setPlaying(playing) {
  anim.playing = playing;
  anim.els.play.textContent = playing ? "Pause" : "Play";
  if (playing && anim.timer === null) {
    anim.timer = setInterval(stepAnimation, PACE_MS);
  } else if (!playing && anim.timer !== null) {
    clearInterval(anim.timer);
    anim.timer = null;
  }
}

function mountScaleAnimation(mount) {
  mount.innerHTML = animationMarkup();

  anim = {
    playing: false,
    timer: null,
    els: {
      play: document.getElementById("btl-play"),
      jump: document.getElementById("btl-jump"),
      reset: document.getElementById("btl-reset"),
      count: document.getElementById("btl-count"),
      model: document.getElementById("btl-model"),
      left: document.getElementById("btl-pair-left"),
      right: document.getElementById("btl-pair-right"),
      vs: document.getElementById("btl-vs"),
      rows: IMAGES.map((_, i) => document.getElementById(`btl-row-${i}`)),
      dots: IMAGES.map((_, i) => document.getElementById(`btl-dot-${i}`)),
      bars: IMAGES.map((_, i) => document.getElementById(`btl-bar-${i}`)),
      truths: IMAGES.map((_, i) => document.getElementById(`btl-truth-${i}`)),
    },
  };

  // Decode all eight up front so swapping the pair never flashes an empty box.
  for (const [id] of IMAGES) new Image().src = IMAGE_ROOT + id + ".jpg";

  drawCurve();
  resetAnimation();

  anim.els.play.addEventListener("click", () => setPlaying(!anim.playing));
  anim.els.jump.addEventListener("click", () => runAhead(JUMP_TO));
  anim.els.reset.addEventListener("click", () => {
    setPlaying(false);
    resetAnimation();
  });

  /*
   * Autoplay once the widget is on screen, because the settling is the point
   * and a static first impression hides it. Anyone who has asked for less
   * motion gets it paused, and a single comparison drawn so the scale is not
   * blank.
   */
  const stillness = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (stillness.matches) {
    stepAnimation();
    return;
  }

  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting && anim.count === 0) setPlaying(true);
    }
  }, { threshold: 0.4 });
  watcher.observe(mount);
}

// ---------------------------------------------------------------------------
// Widget 2: how many comparisons do we need?
// ---------------------------------------------------------------------------

/*
 * The study's own simulation, for a pool of 10,000 images: 100 simulated
 * experiments per row, pairs drawn at random, strengths refitted, then scored
 * against the truth.
 *
 *   [trials per image, total trials, P(one connected scale), rank recovery]
 *
 * "Rank recovery" is the Spearman correlation between the true and recovered
 * rank order. "One connected scale" is the chance that every image is joined
 * to every other through some chain of comparisons, which is what the model
 * needs before any image can be placed against any other.
 *
 * Summarised from pwc/btl_sim/simulation_p10-250_images5000-75000.csv over the
 * n_players == 10000 rows. The simulation ran at one hundredth scale (so the
 * 10,000-image row was run as 100 images and the trial count scaled to match),
 * which is why the honest x axis is trials per image rather than images.
 */
const POWER = [
  [0.45, 4500, 0.00, 0.292],
  [0.90, 9000, 0.00, 0.394],
  [1.35, 13500, 0.00, 0.424],
  [1.80, 18000, 0.03, 0.475],
  [2.25, 22500, 0.34, 0.540],
  [2.70, 27000, 0.75, 0.592],
  [3.15, 31500, 0.83, 0.641],
  [3.60, 36000, 0.90, 0.668],
  [4.05, 40500, 0.97, 0.710],
  [4.50, 45000, 0.98, 0.739],
  [4.95, 49500, 1.00, 0.751],
  [5.40, 54000, 1.00, 0.773],
  [5.85, 58500, 1.00, 0.789],
  [6.30, 63000, 1.00, 0.809],
  [6.75, 67500, 1.00, 0.815],
  [7.20, 72000, 1.00, 0.826],
  [7.65, 76500, 1.00, 0.839],
  [8.10, 81000, 1.00, 0.838],
  [8.55, 85500, 1.00, 0.848],
  [9.00, 90000, 1.00, 0.853],
  [9.45, 94500, 1.00, 0.866],
  [9.90, 99000, 1.00, 0.868],
  [10.35, 103500, 1.00, 0.870],
  [10.80, 108000, 1.00, 0.872],
  [11.25, 112500, 1.00, 0.882],
];

// The row the study actually ran: 40,500 trials, 4.05 comparisons per image.
const CHOSEN = 8;

const PLOT = { x0: 34, x1: 246, y0: 14, y1: 104 };

function powerMarkup() {
  const xOf = (i) => PLOT.x0 + (i / (POWER.length - 1)) * (PLOT.x1 - PLOT.x0);
  const yOf = (v) => PLOT.y1 - v * (PLOT.y1 - PLOT.y0);
  const path = (column) =>
    POWER.map((row, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(row[column]).toFixed(1)}`).join(" ");

  return `
    <div class="btl-power">
      <svg viewBox="0 0 260 124" class="btl-power-plot" role="img"
           aria-label="Connected-scale probability and rank recovery against comparisons per image">
        <line x1="${PLOT.x0}" y1="${PLOT.y1}" x2="${PLOT.x1}" y2="${PLOT.y1}" class="btl-axis" />
        <line x1="${PLOT.x0}" y1="${PLOT.y0}" x2="${PLOT.x0}" y2="${PLOT.y1}" class="btl-axis" />
        <text x="30" y="${PLOT.y1 + 3}" class="btl-curve-label" text-anchor="end">0</text>
        <text x="30" y="${PLOT.y0 + 4}" class="btl-curve-label" text-anchor="end">1</text>
        <line id="btl-power-rule" class="btl-power-rule"
              x1="${xOf(CHOSEN)}" y1="${PLOT.y0}" x2="${xOf(CHOSEN)}" y2="${PLOT.y1}" />
        <path class="btl-power-line btl-power-conn" d="${path(2)}" />
        <path class="btl-power-line btl-power-rho" d="${path(3)}" />
        <circle id="btl-power-conn-dot" class="btl-power-dot btl-power-conn-dot" r="3" />
        <circle id="btl-power-rho-dot" class="btl-power-dot btl-power-rho-dot" r="3" />
        <text x="${PLOT.x0}" y="114" class="btl-curve-label">0.45</text>
        <text x="${PLOT.x1}" y="114" class="btl-curve-label" text-anchor="end">11.25</text>
        <text x="${(PLOT.x0 + PLOT.x1) / 2}" y="123" class="btl-curve-label" text-anchor="middle">comparisons per image</text>
      </svg>

      <p class="btl-power-key">
        <span class="btl-key-conn">One connected scale</span>
        <span class="btl-key-rho">Rank recovery</span>
      </p>

      <label class="btl-power-label" for="btl-power-slider">
        Comparisons per image
      </label>
      <input type="range" id="btl-power-slider" class="btl-power-slider"
             min="0" max="${POWER.length - 1}" step="1" value="${CHOSEN}" />

      <dl class="btl-power-readout">
        <div><dt>Comparisons per image</dt><dd id="btl-power-per">4.05</dd></div>
        <div><dt>Total comparisons</dt><dd id="btl-power-total">40,500</dd></div>
        <div><dt>One connected scale</dt><dd id="btl-power-conn">97%</dd></div>
        <div><dt>Rank recovery</dt><dd id="btl-power-rho">0.71</dd></div>
      </dl>

      <p class="btl-power-note" id="btl-power-note"></p>
    </div>`;
}

function updatePower(index) {
  const [per, total, connected, rho] = POWER[index];
  const xOf = (i) => PLOT.x0 + (i / (POWER.length - 1)) * (PLOT.x1 - PLOT.x0);
  const yOf = (v) => PLOT.y1 - v * (PLOT.y1 - PLOT.y0);

  document.getElementById("btl-power-per").textContent = per.toFixed(2);
  document.getElementById("btl-power-total").textContent = total.toLocaleString("en-AU");
  document.getElementById("btl-power-conn").textContent = `${Math.round(connected * 100)}%`;
  document.getElementById("btl-power-rho").textContent = rho.toFixed(2);

  const rule = document.getElementById("btl-power-rule");
  rule.setAttribute("x1", xOf(index));
  rule.setAttribute("x2", xOf(index));

  const connDot = document.getElementById("btl-power-conn-dot");
  connDot.setAttribute("cx", xOf(index));
  connDot.setAttribute("cy", yOf(connected));
  const rhoDot = document.getElementById("btl-power-rho-dot");
  rhoDot.setAttribute("cx", xOf(index));
  rhoDot.setAttribute("cy", yOf(rho));

  const note = document.getElementById("btl-power-note");
  if (index === CHOSEN) {
    note.innerHTML =
      "<strong>This is what the study ran.</strong> 40,500 comparisons per " +
      "feature was the cheapest setting that still joined all 10,000 images " +
      "into one scale more than 97% of the time.";
  } else if (connected < 0.5) {
    note.textContent =
      "Too few. The images break into separate islands that were never " +
      "compared, so there is no single scale to put them on.";
  } else if (index < CHOSEN) {
    note.textContent =
      "Cheaper, but the scale fails to connect often enough to rely on.";
  } else {
    note.textContent =
      "More comparisons keep improving the rank order, at a cost of about " +
      `${Math.round((total - 40500) / 400).toLocaleString("en-AU")} extra participants per feature.`;
  }
}

function mountPowerSlider(mount) {
  mount.innerHTML = powerMarkup();
  const slider = document.getElementById("btl-power-slider");
  slider.addEventListener("input", () => updatePower(Number(slider.value)));
  updatePower(CHOSEN);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const scaleMount = document.getElementById("btl-scale-mount");
if (scaleMount) mountScaleAnimation(scaleMount);

const powerMount = document.getElementById("btl-power-mount");
if (powerMount) mountPowerSlider(powerMount);
