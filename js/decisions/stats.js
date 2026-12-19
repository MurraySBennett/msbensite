/*
 * The maths behind the decision-experiment walkthrough.
 *
 * This is the one shared module on the page, against the house habit of giving
 * every widget its own self-contained file. The reason is that six widgets all
 * read the same posterior and the same expected loss, and six copies of a
 * convolution would be six chances for the page to contradict itself about the
 * number a reader is being asked to act on. Everything here is pure: no DOM, no
 * globals, no module-level mutable state. That is what makes it testable
 * against assets/code/offer-experiment.R, which reproduces every number below.
 *
 * Nothing here is approximate unless its name says so. The binomial sampler is
 * exact rather than normal-approximated, because section 4 exists to show what
 * repeated testing does to a sampling distribution and an approximate sampling
 * distribution would be arguing with the point being made.
 */

// ---------------------------------------------------------------------------
// Random numbers
// ---------------------------------------------------------------------------

/*
 * A small linear congruential generator, seeded, so that a figure looks the
 * same on every visit and a reader who finds something odd can be told exactly
 * which draw produced it. Numerical Recipes constants.
 */
export function rng(seed = 20261215) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** One standard normal draw, by Box-Muller. */
export function normalDraw(random) {
  let u = 0;
  while (u === 0) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/*
 * A Gamma(shape, 1) draw by Marsaglia and Tsang (2000), with Johnk's boost for
 * shape below one. Exact, and the building block for Beta and so for Binomial.
 */
export function gammaDraw(random, shape) {
  if (shape < 1) {
    return gammaDraw(random, shape + 1) * Math.pow(random(), 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x = 0;
    let v = 0;
    do {
      x = normalDraw(random);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = random();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** A Beta(a, b) draw, as the share one of two Gamma draws takes of their sum. */
export function betaDraw(random, a, b) {
  const g1 = gammaDraw(random, a);
  const g2 = gammaDraw(random, b);
  return g1 / (g1 + g2);
}

/*
 * An exact Binomial(n, p) draw.
 *
 * Summing n Bernoulli draws is correct and far too slow: section 2 sweeps
 * thousands of simulated experiments at n in the tens of thousands. This uses
 * Relles' recursion instead. The ath smallest of n uniforms is Beta(a, n+1-a),
 * so draw that order statistic, see which side of p it falls, and recurse on
 * the uniforms that remain. Each step halves n, so a draw at n = 100,000 costs
 * about seventeen Beta draws rather than 100,000 comparisons.
 */
export function binomialDraw(random, n, p) {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (n < 24) {
    let count = 0;
    for (let i = 0; i < n; i += 1) if (random() < p) count += 1;
    return count;
  }
  const a = 1 + Math.floor(n / 2);
  const b = n + 1 - a;
  const x = betaDraw(random, a, b);
  if (x >= p) return binomialDraw(random, a - 1, p / x);
  return a + binomialDraw(random, b - 1, (p - x) / (1 - x));
}

// ---------------------------------------------------------------------------
// Distribution functions
// ---------------------------------------------------------------------------

/*
 * The standard normal CDF, by Hart's rational approximation.
 *
 * The shorter Abramowitz and Stegun form is good to about 1.5e-7, which sounds
 * ample until it is fed to the quantile refinement below, where it turns into
 * an error a thousand times larger. Hart's is good to roughly machine
 * precision across the whole range and costs a few more multiplications.
 */
export function normalCdf(z) {
  const x = Math.abs(z);
  let tail = 0;
  if (x <= 37) {
    const e = Math.exp(-x * x / 2);
    if (x < 7.07106781186547) {
      let numerator = 3.52624965998911e-02 * x + 0.700383064443688;
      numerator = numerator * x + 6.37396220353165;
      numerator = numerator * x + 33.912866078383;
      numerator = numerator * x + 112.079291497871;
      numerator = numerator * x + 221.213596169931;
      numerator = numerator * x + 220.206867912376;
      let denominator = 8.83883476483184e-02 * x + 1.75566716318264;
      denominator = denominator * x + 16.064177579207;
      denominator = denominator * x + 86.7807322029461;
      denominator = denominator * x + 296.564248779674;
      denominator = denominator * x + 637.333633378831;
      denominator = denominator * x + 793.826512519948;
      denominator = denominator * x + 440.413735824752;
      tail = e * numerator / denominator;
    } else {
      // A continued fraction, which is the accurate form far out in the tail.
      let b = x + 0.65;
      b = x + 4 / b;
      b = x + 3 / b;
      b = x + 2 / b;
      b = x + 1 / b;
      tail = e / (b * 2.506628274631);
    }
  }
  return z > 0 ? 1 - tail : tail;
}

/*
 * The standard normal quantile, by Acklam's rational approximation with one
 * Halley refinement. Used for the critical value in the power formula, so that
 * changing the significance level is a one-line change rather than a new
 * hardcoded 1.96.
 */
export function normalQuantile(p) {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
    1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
    6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
    -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
    3.754408661907416e+00];
  const low = 0.02425;
  let x = 0;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - low) {
    const q = p - 0.5;
    const r = q * q;
    x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q
      / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normalCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
  return x - u / (1 + x * u / 2);
}

/** log Gamma, by the Lanczos approximation with g = 7 and nine coefficients. */
export function logGamma(x) {
  const g = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  }
  const z = x - 1;
  let sum = g[0];
  for (let i = 1; i < 9; i += 1) sum += g[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** log of the Beta function, which is the Beta density's normalising constant. */
export function logBeta(a, b) {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

// ---------------------------------------------------------------------------
// The experiment
// ---------------------------------------------------------------------------

/**
 * Split a sample into a control holdout and a treated group.
 * Returns whole people, because half a person cannot be sent a letter.
 */
export function allocate(total, holdoutFraction) {
  const control = Math.max(1, Math.min(total - 1, Math.round(total * holdoutFraction)));
  return { control, treated: total - control };
}

/**
 * The chance a two-proportion test at this design calls the true effect.
 *
 * Plain reading: how far the true uplift sits past the wobble you would expect
 * from splitting people at random, measured in units of that wobble.
 */
export function power({ baseline, uplift, control, treated, alpha = 0.05 }) {
  const p0 = baseline;
  const p1 = Math.min(0.999999, Math.max(0.000001, baseline + uplift));
  const total = control + treated;
  const pooled = (control * p0 + treated * p1) / total;
  const seNull = Math.sqrt(pooled * (1 - pooled) * (1 / control + 1 / treated));
  const seAlt = Math.sqrt(p0 * (1 - p0) / control + p1 * (1 - p1) / treated);
  if (seAlt === 0) return uplift === 0 ? alpha : 1;
  const critical = normalQuantile(1 - alpha / 2);
  const reach = (Math.abs(uplift) - critical * seNull) / seAlt;
  const far = (-Math.abs(uplift) - critical * seNull) / seAlt;
  return normalCdf(reach) + normalCdf(far);
}

/**
 * One simulated experiment. Returns the counts and the two-sided p-value from
 * the pooled-variance two-proportion test, which is the test section 4 peeks at.
 */
export function runTrial(random, { baseline, uplift, control, treated }) {
  const p1 = Math.min(1, Math.max(0, baseline + uplift));
  const controlHits = binomialDraw(random, control, baseline);
  const treatedHits = binomialDraw(random, treated, p1);
  return { controlHits, treatedHits, control, treated, pValue: pValueFor(controlHits, control, treatedHits, treated) };
}

/**
 * The one-sided p-value for the treated arm beating the control arm.
 *
 * One-sided because the decision is one-sided: nobody rolls an offer out on the
 * strength of it having done significantly worse than nothing. Testing it
 * two-sided at 5% and then also requiring the treated arm to be ahead is a
 * one-sided test at 2.5%, which cannot hold the 5% line section 4 draws, so it
 * is written out properly here rather than assembled from the two-sided one at
 * the call site.
 */
export function oneSidedPValue(controlHits, control, treatedHits, treated) {
  const twoSided = pValueFor(controlHits, control, treatedHits, treated);
  if (control <= 0 || treated <= 0) return 1;
  const ahead = treatedHits / treated > controlHits / control;
  return ahead ? twoSided / 2 : 1 - twoSided / 2;
}

/** The two-sided p-value for a difference in two proportions, pooled variance. */
export function pValueFor(controlHits, control, treatedHits, treated) {
  if (control <= 0 || treated <= 0) return 1;
  const pooled = (controlHits + treatedHits) / (control + treated);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / control + 1 / treated));
  if (se === 0) return 1;
  const z = (treatedHits / treated - controlHits / control) / se;
  return 2 * (1 - normalCdf(Math.abs(z)));
}

// ---------------------------------------------------------------------------
// The posterior
// ---------------------------------------------------------------------------

/*
 * The uplift posterior is computed on a grid rather than from draws.
 *
 * Both arms are conjugate, so each marginal is a Beta in closed form, and the
 * difference of two independent Betas is their convolution. Doing that integral
 * numerically costs about as much as sampling and buys two things worth having:
 * the curve is smooth enough to animate frame by frame without flickering, and
 * it is deterministic, so the R script can land on the same numbers instead of
 * merely nearby ones.
 */
/** The posterior for one arm. Beta(1,1) prior, so one success and one failure. */
export function armPosterior(hits, n, prior = { a: 1, b: 1 }) {
  return { a: prior.a + hits, b: prior.b + Math.max(0, n - hits) };
}

/** The mean and standard deviation of a Beta, in closed form. */
export function betaMoments({ a, b }) {
  const total = a + b;
  return { mean: a / total, sd: Math.sqrt(a * b / (total * total * (total + 1))) };
}

/*
 * A Beta density on cells of a given width, covering the eight standard
 * deviations either side of its mean that hold all of it.
 *
 * A fixed grid over the whole zero-to-one range was the obvious first attempt
 * and it is wrong at the sample sizes this page uses: at n = 10,000 a posterior
 * is about three cells wide, so the curve comes out as a staircase and its
 * tails come out as guesses. Sizing the cells from the posterior's own spread
 * keeps the resolution the same whatever the reader does to the sliders.
 */
function rateCells({ a, b }, step) {
  const { mean, sd } = betaMoments({ a, b });
  const low = Math.max(step / 2, mean - 8 * sd);
  const high = Math.min(1 - step / 2, mean + 8 * sd);
  const count = Math.max(3, Math.round((high - low) / step) + 1);
  const logNorm = logBeta(a, b);
  const values = new Float64Array(count);
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    const x = low + i * step;
    const logPdf = (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - logNorm;
    const value = Math.exp(logPdf);
    values[i] = Number.isFinite(value) && value > 0 ? value : 0;
    total += values[i];
  }
  for (let i = 0; i < count; i += 1) values[i] /= total;
  return { start: low, values };
}

/**
 * The posterior for the uplift, as a probability mass over a grid of uplifts.
 *
 * Plain reading: for every size the uplift could be, add up every pair of
 * response rates that would produce it, weighted by how believable each is.
 */
export function upliftPosterior(controlHits, control, treatedHits, treated, prior) {
  const controlArm = armPosterior(controlHits, control, prior);
  const treatedArm = armPosterior(treatedHits, treated, prior);
  const spreads = [betaMoments(controlArm).sd, betaMoments(treatedArm).sd];
  const narrow = Math.min(...spreads);
  const wide = Math.max(...spreads);
  /*
   * Thirty cells per standard deviation of the narrower posterior, bounded at
   * both ends: the wider arm never gets more than about three thousand cells,
   * which keeps the convolution inside a frame, and the narrower one never
   * gets fewer than about twenty-four, which keeps its shape.
   */
  const step = Math.min(narrow / 1.5, Math.max(narrow / 30, wide / 180));
  const low = rateCells(controlArm, step);
  const high = rateCells(treatedArm, step);
  const span = low.values.length + high.values.length - 1;
  const mass = new Float64Array(span);
  for (let i = 0; i < high.values.length; i += 1) {
    const weight = high.values[i];
    if (weight < 1e-15) continue;
    for (let j = 0; j < low.values.length; j += 1) {
      const other = low.values[j];
      if (other < 1e-15) continue;
      mass[i - j + low.values.length - 1] += weight * other;
    }
  }
  const base = high.start - low.start - (low.values.length - 1) * step;
  const grid = new Float64Array(span);
  for (let k = 0; k < span; k += 1) grid[k] = base + k * step;
  return { grid, mass, step };
}

/**
 * The chance the uplift clears a threshold.
 *
 * Each grid point stands for a cell one step wide, so a threshold landing
 * inside a cell takes its share of that cell rather than all of it or none.
 * Without that, two identical arms come out at a 47% chance of beating each
 * other instead of an even one, because the whole cell sitting exactly on zero
 * gets thrown away.
 */
export function probabilityAbove({ grid, mass, step }, threshold) {
  let total = 0;
  for (let k = 0; k < grid.length; k += 1) {
    const right = grid[k] + step / 2;
    if (right <= threshold) continue;
    const left = grid[k] - step / 2;
    if (left >= threshold) total += mass[k];
    else total += mass[k] * (right - threshold) / step;
  }
  return total;
}

/** The posterior mean uplift. */
export function posteriorMean({ grid, mass }) {
  let total = 0;
  for (let k = 0; k < grid.length; k += 1) total += grid[k] * mass[k];
  return total;
}

/**
 * A central credible interval on the uplift, read off the grid with the
 * straddling cell shared the same way the tail probability shares it.
 */
export function credibleInterval({ grid, mass, step }, width = 0.95) {
  const tail = (1 - width) / 2;
  const at = (target) => {
    let cumulative = 0;
    for (let k = 0; k < grid.length; k += 1) {
      if (cumulative + mass[k] >= target) {
        const within = mass[k] > 0 ? (target - cumulative) / mass[k] : 0.5;
        return grid[k] - step / 2 + within * step;
      }
      cumulative += mass[k];
    }
    return grid[grid.length - 1] + step / 2;
  };
  return { low: at(tail), high: at(1 - tail) };
}

/**
 * What each choice stands to lose, in response rate and then in money.
 *
 * Plain reading: if you roll the offer out and the uplift turns out not to pay
 * for the offer, this is how far short it falls, averaged over everything the
 * data still allows. Holding is the mirror image.
 */
export function expectedLoss({ grid, mass, step }, breakEven, valuePerResponse, population) {
  let rollout = 0;
  let hold = 0;
  for (let k = 0; k < grid.length; k += 1) {
    if (mass[k] === 0) continue;
    const left = grid[k] - step / 2;
    const right = grid[k] + step / 2;
    if (right <= breakEven) {
      rollout += (breakEven - grid[k]) * mass[k];
    } else if (left >= breakEven) {
      hold += (grid[k] - breakEven) * mass[k];
    } else {
      /*
       * The cell the threshold cuts through. Spreading the cell's mass evenly
       * across its width, the part below the threshold averages half its own
       * depth and the part above averages half of its own. Working it out this
       * way rather than assigning the whole cell to one side keeps
       * rollout - hold equal to break-even minus the posterior mean exactly,
       * which is the identity the tests hold these two numbers to.
       */
      const below = breakEven - left;
      const above = right - breakEven;
      rollout += mass[k] * (below / step) * (below / 2);
      hold += mass[k] * (above / step) * (above / 2);
    }
  }
  return {
    rolloutRate: rollout,
    holdRate: hold,
    rolloutDollars: rollout * valuePerResponse * population,
    holdDollars: hold * valuePerResponse * population,
  };
}

/*
 * The same two losses under a normal approximation to the posterior.
 *
 * Section 4 simulates a stopping rule thousands of times, each with up to
 * twenty interim analyses, and a grid convolution at every one of those is far
 * too slow to run while a reader drags a slider. The mean and the variance of a
 * difference of independent Betas are both exact, so only the shape is being
 * approximated, and at the sample sizes an interim analysis reaches that shape
 * is very close to normal. The engine tests pin how close.
 */
export function normalUpliftPosterior(controlHits, control, treatedHits, treated, prior) {
  const low = betaMoments(armPosterior(controlHits, control, prior));
  const high = betaMoments(armPosterior(treatedHits, treated, prior));
  return { mean: high.mean - low.mean, sd: Math.sqrt(low.sd * low.sd + high.sd * high.sd) };
}

/** The standard normal density, needed for the closed-form expected loss. */
export function normalPdf(z) {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/**
 * Expected loss when the uplift posterior is taken as normal.
 *
 * For X normal with mean m and spread s, E[max(0, t - X)] is exactly
 * (t - m)Phi(z) + s phi(z) with z = (t - m)/s, and the other direction follows
 * from E[(X - t)+] = (m - t) + E[(t - X)+]. No integration and no sampling.
 */
export function normalExpectedLoss({ mean, sd }, breakEven, valuePerResponse, population) {
  if (!(sd > 0)) {
    const shortfall = Math.max(0, breakEven - mean);
    const excess = Math.max(0, mean - breakEven);
    return {
      rolloutRate: shortfall,
      holdRate: excess,
      rolloutDollars: shortfall * valuePerResponse * population,
      holdDollars: excess * valuePerResponse * population,
    };
  }
  const z = (breakEven - mean) / sd;
  const rollout = (breakEven - mean) * normalCdf(z) + sd * normalPdf(z);
  const hold = (mean - breakEven) + rollout;
  return {
    rolloutRate: rollout,
    holdRate: hold,
    rolloutDollars: rollout * valuePerResponse * population,
    holdDollars: hold * valuePerResponse * population,
  };
}

/**
 * The smallest true uplift this design would reliably detect.
 *
 * Power has no closed form in the uplift, because the uplift sits inside both
 * standard errors as well as in the numerator, so this bisects on it instead.
 * Returns null when no uplift in range reaches the target, which is a real
 * answer for a small design rather than an error.
 *
 * Plain reading: the smallest real effect you could expect to catch, rather
 * than the smallest one you would like to catch.
 */
export function minimumDetectableEffect({ baseline, control, treated, alpha = 0.05, target = 0.8 }) {
  const ceiling = Math.min(0.95, 1 - baseline - 1e-9);
  if (ceiling <= 0) return null;
  const reaches = (uplift) => power({ baseline, uplift, control, treated, alpha }) >= target;
  if (!reaches(ceiling)) return null;
  let low = 0;
  let high = ceiling;
  for (let i = 0; i < 60; i += 1) {
    const middle = (low + high) / 2;
    if (reaches(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * How much randomising whole groups costs against splitting within them.
 *
 * Treat one mob, leave another, and the comparison carries every way those two
 * mobs already differed. The standard design effect for that is
 * 1 + (m - 1) rho, with m the size of a group and rho how alike its members
 * are. Splitting within each group instead brings it back to 1.
 *
 * Plain reading: comparing whole groups wastes most of your animals, because
 * you are really comparing a handful of groups rather than thousands of
 * animals.
 */
export function clusterDesignEffect(clusterSize, intraclusterCorrelation) {
  if (clusterSize <= 1) return 1;
  return 1 + (clusterSize - 1) * Math.max(0, intraclusterCorrelation);
}

/**
 * The uplift the offer has to reach before it pays for itself.
 *
 * Plain reading: divide what it costs to send by what a response is worth, and
 * that is the extra response rate the message has to buy to break even.
 */
export function breakEvenUplift(costPerMessage, valuePerResponse) {
  if (valuePerResponse <= 0) return Infinity;
  return costPerMessage / valuePerResponse;
}

// ---------------------------------------------------------------------------
// Sharing strength across segments
// ---------------------------------------------------------------------------

/**
 * A normal-normal hierarchical model over segment uplifts, fitted by maximum
 * marginal likelihood.
 *
 * Each segment's observed uplift is treated as its true uplift plus noise of a
 * size the segment's own sample sets, and the true uplifts are treated as draws
 * from one common normal. Plain reading: segments are allowed to differ, but a
 * segment with little data is told to look like the others until it has earned
 * the right not to.
 *
 * This is the fast stand-in for the Stan fit in the companion R script, and it
 * is the whole model rather than a heuristic: the only thing it gives up is the
 * uncertainty in mu and tau, which it fixes at their maximum-likelihood values
 * instead of integrating over.
 */
export function hierarchicalFit(estimates, standardErrors) {
  const n = estimates.length;
  const logMarginal = (tauSquared) => {
    let weightTotal = 0;
    let weighted = 0;
    for (let j = 0; j < n; j += 1) {
      const w = 1 / (tauSquared + standardErrors[j] ** 2);
      weightTotal += w;
      weighted += w * estimates[j];
    }
    const mu = weighted / weightTotal;
    let total = 0;
    for (let j = 0; j < n; j += 1) {
      const variance = tauSquared + standardErrors[j] ** 2;
      total += -0.5 * (Math.log(2 * Math.PI * variance) + (estimates[j] - mu) ** 2 / variance);
    }
    return { value: total, mu };
  };

  /*
   * A grid then a local refinement, rather than a solver. The likelihood in
   * tau squared is well behaved but its maximum sits at zero often enough that
   * a derivative method needs a boundary case anyway, and a reader stepping a
   * slider will not notice the difference between this and Brent.
   */
  const spread = Math.max(...standardErrors) * 8 + 0.02;
  let best = { tauSquared: 0, ...logMarginal(0) };
  const steps = 400;
  for (let i = 1; i <= steps; i += 1) {
    const tauSquared = (i / steps) ** 2 * spread ** 2;
    const candidate = logMarginal(tauSquared);
    if (candidate.value > best.value) best = { tauSquared, ...candidate };
  }
  const low = Math.max(0, best.tauSquared - (spread ** 2) / steps);
  const high = best.tauSquared + (spread ** 2) / steps;
  for (let i = 0; i <= 60; i += 1) {
    const tauSquared = low + (high - low) * (i / 60);
    const candidate = logMarginal(tauSquared);
    if (candidate.value > best.value) best = { tauSquared, ...candidate };
  }

  const tauSquared = best.tauSquared;
  const mu = best.mu;
  const pooled = [];
  const pooledSe = [];
  for (let j = 0; j < n; j += 1) {
    const precisionData = 1 / standardErrors[j] ** 2;
    const precisionPrior = tauSquared > 0 ? 1 / tauSquared : Infinity;
    if (!Number.isFinite(precisionPrior)) {
      pooled.push(mu);
      pooledSe.push(Math.sqrt(1 / Object.values(standardErrors).reduce((sum, s) => sum + 1 / s ** 2, 0)));
    } else {
      pooled.push((estimates[j] * precisionData + mu * precisionPrior) / (precisionData + precisionPrior));
      pooledSe.push(Math.sqrt(1 / (precisionData + precisionPrior)));
    }
  }
  return { mu, tau: Math.sqrt(tauSquared), pooled, pooledSe };
}

/**
 * How much a segment's own data counts towards its own answer, from none to all.
 * Plain reading: a segment with plenty of data keeps its own number, and a
 * segment with little borrows most of it from the others.
 */
export function shrinkageWeight(standardError, tau) {
  if (tau <= 0) return 0;
  const precisionData = 1 / standardError ** 2;
  const precisionPrior = 1 / tau ** 2;
  return precisionData / (precisionData + precisionPrior);
}
