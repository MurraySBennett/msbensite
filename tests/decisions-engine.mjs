/*
 * Tests for the decision-experiment walkthrough's maths.
 *
 * The page asks a reader to act on numbers it computes in their browser, so
 * each number needs a check that does not come from the same code that produced
 * it. Three kinds appear below: known values, algebraic identities that must
 * hold whatever the inputs, and agreement between a closed form and a Monte
 * Carlo simulation of the same quantity.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  rng, gammaDraw, betaDraw, binomialDraw,
  normalCdf, normalQuantile, logGamma, logBeta,
  allocate, power, runTrial, pValueFor, oneSidedPValue,
  armPosterior, upliftPosterior, probabilityAbove, posteriorMean,
  credibleInterval, expectedLoss, breakEvenUplift,
  minimumDetectableEffect, clusterDesignEffect,
  normalUpliftPosterior, normalPdf, normalExpectedLoss,
  hierarchicalFit, shrinkageWeight,
} from '../js/decisions/stats.js';
import { population } from '../js/decisions/question.js';
import {
  raceResponseRate, raceDensity, raceMedianWait, simulateRace, fitRace,
} from '../js/decisions/race.js';
import {
  fréchet, strataAt, netValue, flipShare, verdictAcross, boundsPosterior,
} from '../js/decisions/strata.js';

const close = (actual, expected, tolerance, label) => {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} is not within ${tolerance} of ${expected}`);
};

// ---------------------------------------------------------------------------
// Distribution functions, against values that can be looked up
// ---------------------------------------------------------------------------

test('the normal CDF matches published values', () => {
  close(normalCdf(0), 0.5, 1e-15, 'Phi(0)');
  close(normalCdf(1), 0.841344746068543, 1e-14, 'Phi(1)');
  close(normalCdf(-1), 0.158655253931457, 1e-14, 'Phi(-1)');
  close(normalCdf(1.959963985), 0.975, 1e-10, 'Phi(1.96)');
  close(normalCdf(-2.5758293), 0.005, 1e-8, 'Phi(-2.576)');
  close(normalCdf(-6), 9.865876450377e-10, 1e-17, 'Phi(-6), far into the tail');
  close(normalCdf(-9), 1.1285884059538e-19, 1e-27, 'Phi(-9), the continued fraction branch');
  close(normalCdf(6), 1, 1e-9, 'Phi(6)');
});

test('the normal quantile inverts the normal CDF', () => {
  close(normalQuantile(0.975), 1.959963985, 1e-6, 'z(0.975)');
  close(normalQuantile(0.5), 0, 1e-9, 'z(0.5)');
  close(normalQuantile(0.025), -1.959963985, 1e-6, 'z(0.025)');
  for (const p of [0.001, 0.01, 0.2, 0.4, 0.6, 0.8, 0.99, 0.999]) {
    close(normalCdf(normalQuantile(p)), p, 1e-6, `round trip at ${p}`);
  }
});

test('log Gamma matches known factorials and the half-integer value', () => {
  close(logGamma(1), 0, 1e-10, 'lgamma(1)');
  close(logGamma(2), 0, 1e-10, 'lgamma(2)');
  close(logGamma(5), Math.log(24), 1e-10, 'lgamma(5)');
  close(logGamma(10), Math.log(362880), 1e-9, 'lgamma(10)');
  close(logGamma(0.5), Math.log(Math.sqrt(Math.PI)), 1e-10, 'lgamma(0.5)');
  // B(1,1) = 1, so its log is zero, which is the uniform prior's normaliser.
  close(logBeta(1, 1), 0, 1e-12, 'logBeta(1,1)');
  close(logBeta(2, 3), Math.log(1 / 12), 1e-10, 'logBeta(2,3)');
});

// ---------------------------------------------------------------------------
// Random draws, against their own moments
// ---------------------------------------------------------------------------

test('the seeded generator repeats exactly', () => {
  const first = Array.from({ length: 5 }, rng(7));
  const second = Array.from({ length: 5 }, rng(7));
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, Array.from({ length: 5 }, rng(8)));
});

test('Gamma and Beta draws land on their own means and variances', () => {
  const random = rng(11);
  const shape = 3.4;
  let sum = 0;
  let sumSquares = 0;
  const draws = 40000;
  for (let i = 0; i < draws; i += 1) {
    const x = gammaDraw(random, shape);
    sum += x;
    sumSquares += x * x;
  }
  const mean = sum / draws;
  close(mean, shape, 0.05, 'Gamma mean');
  close(sumSquares / draws - mean * mean, shape, 0.15, 'Gamma variance');

  let betaSum = 0;
  for (let i = 0; i < draws; i += 1) betaSum += betaDraw(random, 2, 5);
  close(betaSum / draws, 2 / 7, 0.005, 'Beta(2,5) mean');
});

test('binomial draws are exact in distribution, not approximate', () => {
  const random = rng(13);
  // Small n takes the Bernoulli path, large n takes the order-statistic
  // recursion. Both must land on n p and n p (1 - p).
  for (const [n, p] of [[10, 0.3], [23, 0.5], [24, 0.5], [500, 0.08], [50000, 0.021]]) {
    let sum = 0;
    let sumSquares = 0;
    const draws = 4000;
    for (let i = 0; i < draws; i += 1) {
      const x = binomialDraw(random, n, p);
      assert.ok(Number.isInteger(x), `${n},${p} gave a non-integer`);
      assert.ok(x >= 0 && x <= n, `${n},${p} gave ${x}, outside [0, n]`);
      sum += x;
      sumSquares += x * x;
    }
    const mean = sum / draws;
    const variance = sumSquares / draws - mean * mean;
    const se = Math.sqrt(n * p * (1 - p) / draws);
    close(mean, n * p, 5 * se, `binomial mean at n=${n}`);
    close(variance, n * p * (1 - p), 0.25 * n * p * (1 - p), `binomial variance at n=${n}`);
  }
  assert.equal(binomialDraw(random, 100, 0), 0);
  assert.equal(binomialDraw(random, 100, 1), 100);
  assert.equal(binomialDraw(random, 0, 0.5), 0);
});

test('an exact binomial beats the normal approximation it replaces', () => {
  /*
   * The point of the exact sampler is the tail, which is where section 4 lives.
   * At n = 60 and p = 0.02 the normal approximation puts about 9% of its mass
   * below zero, where the true distribution has none at all.
   */
  const random = rng(17);
  let negativeWouldBe = 0;
  let draws = 0;
  for (let i = 0; i < 20000; i += 1) {
    const x = binomialDraw(random, 60, 0.02);
    if (x < 0) negativeWouldBe += 1;
    draws += 1;
  }
  assert.equal(negativeWouldBe, 0);
  assert.equal(draws, 20000);
});

// ---------------------------------------------------------------------------
// The design
// ---------------------------------------------------------------------------

test('allocation keeps whole people and never empties an arm', () => {
  for (const fraction of [0, 0.001, 0.1, 0.5, 0.9, 1]) {
    const { control, treated } = allocate(1000, fraction);
    assert.equal(control + treated, 1000, `fraction ${fraction} lost someone`);
    assert.ok(control >= 1 && treated >= 1, `fraction ${fraction} emptied an arm`);
    assert.ok(Number.isInteger(control) && Number.isInteger(treated));
  }
  const { control } = allocate(1000, 0.3);
  assert.equal(control, 300);
});

test('power is the significance level when there is nothing to find', () => {
  close(power({ baseline: 0.08, uplift: 0, control: 5000, treated: 5000 }),
    0.05, 0.002, 'power at a zero uplift');
});

test('power rises with sample size and with the size of the effect', () => {
  const design = { baseline: 0.08, uplift: 0.01 };
  const small = power({ ...design, control: 1000, treated: 1000 });
  const large = power({ ...design, control: 8000, treated: 8000 });
  assert.ok(large > small, 'more people did not help');
  const bigger = power({ baseline: 0.08, uplift: 0.02, control: 1000, treated: 1000 });
  assert.ok(bigger > small, 'a bigger effect did not help');
  assert.ok(small > 0 && large < 1);
});

test('power peaks at an even split and falls away slowly, then quickly', () => {
  /*
   * This is the shape section 2 describes in words, so the words have to match
   * the curve. Power is highest when the holdout is half the sample, gives up
   * little down to about a third, and then falls off a cliff. An earlier draft
   * of the page claimed a fifth was nearly free, which is false at this design
   * and is why the claim is now stated as a third.
   */
  const design = { baseline: 0.08, uplift: 0.01 };
  const at = (fraction) => power({ ...design, ...allocate(20000, fraction) });
  const even = at(0.5);
  for (const fraction of [0.4, 0.3, 0.2, 0.1, 0.02]) {
    assert.ok(at(fraction) < even, `a ${fraction} holdout beat the even split`);
  }
  assert.ok(at(0.4) > at(0.3) && at(0.3) > at(0.2) && at(0.2) > at(0.1),
    'power should fall monotonically as the holdout shrinks below half');
  /*
   * The numbers the prose quotes, at a 20,000 sample, an 8% baseline and a one
   * point uplift: half gives 72%, a third gives 66%, a fifth gives 52% and a
   * twentieth gives 18%. If any of those move, the sentence in section 2 has to
   * move with them.
   */
  close(even, 0.7176, 5e-4, 'power at an even split');
  close(at(0.33), 0.6593, 5e-4, 'power at a third');
  close(at(0.2), 0.5152, 5e-4, 'power at a fifth');
  close(at(0.05), 0.1786, 5e-4, 'power at a twentieth');
});

test('the closed-form power matches a simulation of the same design', () => {
  /*
   * The page draws these two together and tells the reader they agree, so this
   * is the test that makes that sentence honest.
   */
  const design = { baseline: 0.08, uplift: 0.012, ...allocate(16000, 0.3) };
  const expected = power(design);
  const random = rng(19);
  const runs = 4000;
  let detected = 0;
  for (let i = 0; i < runs; i += 1) {
    if (runTrial(random, design).pValue < 0.05) detected += 1;
  }
  const observed = detected / runs;
  const se = Math.sqrt(expected * (1 - expected) / runs);
  close(observed, expected, 4 * se, 'simulated detection rate');
});

test('the test keeps its stated false-positive rate when looked at once', () => {
  const design = { baseline: 0.08, uplift: 0, ...allocate(16000, 0.5) };
  const random = rng(23);
  const runs = 4000;
  let falsePositives = 0;
  for (let i = 0; i < runs; i += 1) {
    if (runTrial(random, design).pValue < 0.05) falsePositives += 1;
  }
  close(falsePositives / runs, 0.05, 4 * Math.sqrt(0.05 * 0.95 / runs), 'single-look error rate');
});

test('the one-sided test holds exactly the level it advertises on a single look', () => {
  /*
   * The rule section 4 compares against its own 5% reference line. An earlier
   * version tested two-sided at 5% and also required the treated arm to be
   * ahead, which is a one-sided test at 2.5% and came in at 2.7%, so the figure
   * was drawing a reference line the rule could never sit on.
   */
  const design = { baseline: 0.062, uplift: 0, ...allocate(20000, 0.5) };
  const random = rng(37);
  const runs = 6000;
  let crossed = 0;
  for (let i = 0; i < runs; i += 1) {
    const trial = runTrial(random, design);
    if (oneSidedPValue(trial.controlHits, trial.control,
                       trial.treatedHits, trial.treated) < 0.05) crossed += 1;
  }
  close(crossed / runs, 0.05, 4 * Math.sqrt(0.05 * 0.95 / runs), 'one-sided size');
});

test('the one-sided p-value splits the two-sided one on the side that is ahead', () => {
  const ahead = oneSidedPValue(80, 1000, 120, 1000);
  close(ahead, pValueFor(80, 1000, 120, 1000) / 2, 1e-12, 'treated ahead');
  const behind = oneSidedPValue(120, 1000, 80, 1000);
  close(behind, 1 - pValueFor(120, 1000, 80, 1000) / 2, 1e-12, 'treated behind');
  assert.ok(ahead < 0.5 && behind > 0.5, 'the two directions did not separate');
  assert.equal(oneSidedPValue(0, 0, 10, 100), 1);
});

test('the p-value is symmetric in which arm did better', () => {
  close(pValueFor(80, 1000, 100, 1000), pValueFor(100, 1000, 80, 1000), 1e-12, 'symmetry');
  assert.equal(pValueFor(0, 0, 10, 100), 1);
  assert.ok(pValueFor(500, 1000, 500, 1000) > 0.99);
});

// ---------------------------------------------------------------------------
// The posterior
// ---------------------------------------------------------------------------

test('a conjugate update adds the successes and the failures', () => {
  assert.deepEqual(armPosterior(30, 100), { a: 31, b: 71 });
  assert.deepEqual(armPosterior(0, 10), { a: 1, b: 11 });
  assert.deepEqual(armPosterior(10, 10), { a: 11, b: 1 });
});

test('the uplift posterior is a probability distribution', () => {
  const post = upliftPosterior(80, 1000, 100, 1000);
  let total = 0;
  for (const m of post.mass) {
    assert.ok(m >= 0, 'negative mass');
    total += m;
  }
  close(total, 1, 1e-9, 'total mass');
  assert.equal(post.grid.length, post.mass.length);
  // The grid is sized from the posterior rather than fixed, so what matters is
  // that it is evenly spaced and wide enough to hold the whole interval.
  close(post.grid[1] - post.grid[0], post.step, 1e-15, 'even spacing');
  const wide = credibleInterval(post, 0.9999);
  assert.ok(post.grid[0] < wide.low && post.grid[post.grid.length - 1] > wide.high,
    'the grid is narrower than the distribution on it');
  assert.ok(post.grid.length < 8000, `grid came out at ${post.grid.length} cells, too slow to animate`);
});

test('the grid stays well resolved and affordable across the sample sizes used', () => {
  for (const [h0, n0, h1, n1] of [[8, 100, 12, 100], [800, 10000, 1000, 10000],
    [8000, 100000, 10000, 100000], [2, 50, 900, 10000]]) {
    const post = upliftPosterior(h0, n0, h1, n1);
    const spread = credibleInterval(post, 0.95);
    const cells = (spread.high - spread.low) / post.step;
    assert.ok(cells > 20, `only ${cells} cells across the interval at n=${n0}/${n1}`);
    assert.ok(post.grid.length < 8000, `${post.grid.length} cells at n=${n0}/${n1}`);
  }
});

test('the posterior mean uplift is the difference of the two arm means', () => {
  /*
   * An exact identity rather than a tolerance: the mean of a difference is the
   * difference of the means whatever the shapes are, so if the convolution is
   * wired up wrongly this is what catches it.
   */
  for (const [h0, n0, h1, n1] of [[80, 1000, 100, 1000], [5, 50, 40, 900],
    [8, 100, 12, 100], [8000, 100000, 10000, 100000], [2, 50, 900, 10000]]) {
    const a0 = armPosterior(h0, n0);
    const a1 = armPosterior(h1, n1);
    const exact = a1.a / (a1.a + a1.b) - a0.a / (a0.a + a0.b);
    close(posteriorMean(upliftPosterior(h0, n0, h1, n1)), exact, 1e-6,
      `mean at ${h0}/${n0} against ${h1}/${n1}`);
  }
});

test('the grid is coarse only where nobody should be acting on it anyway', () => {
  /*
   * Ten people in each arm with every treated one responding and no control one
   * is the worst case for cells sized by a posterior's own spread, because the
   * posteriors are J-shaped and run into the ends of the zero-to-one range. The
   * mean comes out about 3e-4 off. Recording it rather than tuning it away:
   * the page never offers a sample that small, and a result like that one is
   * not something a decision should rest on in the first place.
   */
  const post = upliftPosterior(0, 10, 10, 10);
  close(posteriorMean(post), 11 / 12 - 1 / 12, 5e-4, 'mean in the degenerate corner');
});

test('equal arms give an even chance either way', () => {
  const post = upliftPosterior(400, 5000, 400, 5000);
  close(probabilityAbove(post, 0), 0.5, 1e-6, 'P(uplift > 0) for identical arms');
  close(posteriorMean(post), 0, 1e-9, 'mean uplift for identical arms');
});

test('more data narrows the credible interval around the same answer', () => {
  const small = credibleInterval(upliftPosterior(80, 1000, 100, 1000));
  const large = credibleInterval(upliftPosterior(800, 10000, 1000, 10000));
  const widthOf = ({ low, high }) => high - low;
  assert.ok(widthOf(large) < widthOf(small) / 2, 'ten times the data did not narrow it');
  assert.ok(small.low < 0.02 && small.high > 0.02, 'the true uplift fell outside the wide interval');
  assert.ok(large.low < 0.02 && large.high > 0.02, 'the true uplift fell outside the narrow interval');
});

test('a credible interval is nested inside a wider one', () => {
  const post = upliftPosterior(80, 1000, 100, 1000);
  const inner = credibleInterval(post, 0.5);
  const outer = credibleInterval(post, 0.95);
  assert.ok(outer.low <= inner.low && outer.high >= inner.high, 'intervals are not nested');
});

test('break-even uplift is the cost divided by the value of a response', () => {
  close(breakEvenUplift(1.1, 580), 0.001896551724, 1e-12, 'rebate letter');
  close(breakEvenUplift(1.8, 145), 0.012413793103, 1e-12, 'savings prompt');
  assert.equal(breakEvenUplift(1, 0), Infinity);
});

test('the two expected losses differ by exactly how far the mean sits from break-even', () => {
  /*
   * E[max(0, t - d)] - E[max(0, d - t)] = t - E[d] for any distribution, so this
   * ties the loss figures to the posterior mean with no tolerance to hide in.
   */
  const post = upliftPosterior(80, 1000, 100, 1000);
  for (const breakEven of [0, 0.002, 0.02, 0.05]) {
    const loss = expectedLoss(post, breakEven, 580, 95000);
    close(loss.rolloutRate - loss.holdRate, breakEven - posteriorMean(post), 1e-9,
      `identity at break-even ${breakEven}`);
    assert.ok(loss.rolloutRate >= 0 && loss.holdRate >= 0, 'a loss went negative');
  }
});

test('expected loss turns into money by the value of a response and the population', () => {
  const post = upliftPosterior(80, 1000, 100, 1000);
  const loss = expectedLoss(post, 0.002, 580, 95000);
  close(loss.rolloutDollars, loss.rolloutRate * 580 * 95000, 1e-6, 'rollout dollars');
  close(loss.holdDollars, loss.holdRate * 580 * 95000, 1e-6, 'hold dollars');
});

test('the leading action is the one with less to lose', () => {
  // An uplift well past break-even should make rolling out the cheaper mistake.
  const good = expectedLoss(upliftPosterior(400, 5000, 600, 5000), 0.002, 580, 95000);
  assert.ok(good.rolloutRate < good.holdRate, 'a clearly good offer preferred holding');
  // An uplift below break-even should reverse it.
  const bad = expectedLoss(upliftPosterior(600, 5000, 400, 5000), 0.002, 580, 95000);
  assert.ok(bad.holdRate < bad.rolloutRate, 'a clearly bad offer preferred rolling out');
});

test('the normal posterior carries the exact mean and spread of the difference', () => {
  for (const [h0, n0, h1, n1] of [[80, 1000, 100, 1000], [400, 5000, 520, 5000]]) {
    const approx = normalUpliftPosterior(h0, n0, h1, n1);
    const exact = upliftPosterior(h0, n0, h1, n1);
    close(approx.mean, posteriorMean(exact), 1e-6, 'mean');
    let variance = 0;
    for (let k = 0; k < exact.grid.length; k += 1) {
      variance += (exact.grid[k] - approx.mean) ** 2 * exact.mass[k];
    }
    // The grid's own variance carries a cell-width term the closed form does
    // not, so allow for that rather than demanding they match to the bit.
    close(Math.sqrt(Math.max(0, variance - exact.step ** 2 / 12)), approx.sd, 1e-6, 'spread');
  }
});

test('the closed-form expected loss keeps the same identity as the exact one', () => {
  const post = { mean: 0.012, sd: 0.004 };
  for (const breakEven of [0, 0.004, 0.012, 0.03]) {
    const loss = normalExpectedLoss(post, breakEven, 580, 95000);
    close(loss.rolloutRate - loss.holdRate, breakEven - post.mean, 1e-12,
      `identity at break-even ${breakEven}`);
    assert.ok(loss.rolloutRate >= 0 && loss.holdRate >= 0, 'a loss went negative');
  }
  // A posterior with no spread left is a decision with nothing to lose one way.
  const certain = normalExpectedLoss({ mean: 0.02, sd: 0 }, 0.01, 580, 95000);
  assert.equal(certain.rolloutRate, 0);
  close(certain.holdRate, 0.01, 1e-12, 'certain hold loss');
});

test('the normal approximation agrees with the exact loss at interim sample sizes', () => {
  /*
   * Section 4 swaps the convolution for the closed form so that twenty interim
   * analyses across thousands of simulated experiments run while a slider
   * moves. This is the test that says what that swap costs, measured on the
   * rollout loss in dollars.
   *
   *   200 per arm    2.96%      the earliest interim look in section 4
   *   500 per arm    1.13%
   *   1,000 per arm  1.67%
   *   5,000 per arm  0.50%
   *   20,000 per arm 0.59%
   *
   * The error comes from the Beta's skewness, which is what the normal shape
   * discards, so it is worst at the smallest sample and fades from there. The
   * page's own source note quotes the 3% figure.
   */
  let worst = 0;
  for (const [h0, n0, h1, n1] of [[30, 500, 40, 500], [60, 1000, 85, 1000],
    [300, 5000, 360, 5000], [1200, 20000, 1400, 20000], [12, 200, 20, 200]]) {
    const exact = expectedLoss(upliftPosterior(h0, n0, h1, n1), 0.0019, 580, 95000);
    const approx = normalExpectedLoss(normalUpliftPosterior(h0, n0, h1, n1), 0.0019, 580, 95000);
    const relative = Math.abs(approx.rolloutDollars - exact.rolloutDollars)
      / Math.max(1, exact.rolloutDollars);
    worst = Math.max(worst, relative);
  }
  assert.ok(worst < 0.035, `the approximation is off by ${(worst * 100).toFixed(2)}% at worst`);
});

// ---------------------------------------------------------------------------
// Sharing strength across segments
// ---------------------------------------------------------------------------

test('identical segments collapse onto one common answer', () => {
  const estimates = [0.02, 0.02, 0.02, 0.02, 0.02, 0.02];
  const errors = estimates.map(() => 0.01);
  const fit = hierarchicalFit(estimates, errors);
  close(fit.tau, 0, 1e-3, 'spread between identical segments');
  close(fit.mu, 0.02, 1e-9, 'common uplift');
  for (const value of fit.pooled) close(value, 0.02, 1e-6, 'pooled estimate');
});

test('segments that genuinely differ keep their own answers', () => {
  const estimates = [-0.04, -0.02, 0.0, 0.02, 0.04, 0.06];
  const errors = estimates.map(() => 0.004);
  const fit = hierarchicalFit(estimates, errors);
  assert.ok(fit.tau > 0.02, `spread came out at ${fit.tau}, too small to be real`);
  for (let j = 0; j < estimates.length; j += 1) {
    close(fit.pooled[j], estimates[j], 0.006, `segment ${j} was over-shrunk`);
  }
});

test('every pooled estimate sits between its own number and the common one', () => {
  const estimates = [0.05, 0.01, -0.02, 0.03, 0.00, 0.02];
  const errors = [0.02, 0.005, 0.03, 0.008, 0.012, 0.004];
  const fit = hierarchicalFit(estimates, errors);
  for (let j = 0; j < estimates.length; j += 1) {
    const low = Math.min(estimates[j], fit.mu) - 1e-9;
    const high = Math.max(estimates[j], fit.mu) + 1e-9;
    assert.ok(fit.pooled[j] >= low && fit.pooled[j] <= high,
      `segment ${j} was pulled past the common uplift`);
    assert.ok(fit.pooledSe[j] <= errors[j] + 1e-9,
      `segment ${j} got less certain by borrowing strength`);
  }
});

test('a noisy segment borrows more than a well-measured one', () => {
  const estimates = [0.05, 0.05, 0.0, 0.0, 0.0, 0.0];
  const errors = [0.04, 0.004, 0.01, 0.01, 0.01, 0.01];
  const fit = hierarchicalFit(estimates, errors);
  const movedNoisy = Math.abs(fit.pooled[0] - estimates[0]);
  const movedPrecise = Math.abs(fit.pooled[1] - estimates[1]);
  assert.ok(movedNoisy > movedPrecise, 'the noisy segment did not borrow more');
  assert.ok(shrinkageWeight(0.04, fit.tau) < shrinkageWeight(0.004, fit.tau));
});

test('sharing strength beats going it alone when segments are small and alike', () => {
  /*
   * The claim section 5 makes, checked the way the section checks it: simulate
   * segments from a common distribution, fit both ways, and compare total
   * squared error against the truth it was generated from.
   */
  const random = rng(29);
  const trueMean = 0.02;
  const trueSpread = 0.004;
  let pooledWins = 0;
  const runs = 300;
  for (let run = 0; run < runs; run += 1) {
    const truth = [];
    const estimates = [];
    const errors = [];
    for (let j = 0; j < 6; j += 1) {
      const segmentTruth = trueMean + trueSpread * (((random() + random() + random()) - 1.5) * 2);
      truth.push(segmentTruth);
      const n = 900;
      const controlHits = binomialDraw(random, n, 0.08);
      const treatedHits = binomialDraw(random, n, 0.08 + segmentTruth);
      const d = treatedHits / n - controlHits / n;
      const pc = controlHits / n;
      const pt = treatedHits / n;
      estimates.push(d);
      errors.push(Math.sqrt(pc * (1 - pc) / n + pt * (1 - pt) / n) || 0.01);
    }
    const fit = hierarchicalFit(estimates, errors);
    let alone = 0;
    let shared = 0;
    for (let j = 0; j < 6; j += 1) {
      alone += (estimates[j] - truth[j]) ** 2;
      shared += (fit.pooled[j] - truth[j]) ** 2;
    }
    if (shared < alone) pooledWins += 1;
  }
  assert.ok(pooledWins / runs > 0.8,
    `partial pooling only won ${pooledWins}/${runs} when it should win nearly always`);
});

test('going it alone catches up when the segments really are far apart', () => {
  const random = rng(31);
  const trueMean = 0.02;
  const trueSpread = 0.05;
  let pooledWins = 0;
  const runs = 300;
  for (let run = 0; run < runs; run += 1) {
    const truth = [];
    const estimates = [];
    const errors = [];
    for (let j = 0; j < 6; j += 1) {
      const segmentTruth = trueMean + trueSpread * (((random() + random() + random()) - 1.5) * 2);
      truth.push(segmentTruth);
      const n = 900;
      const controlHits = binomialDraw(random, n, 0.12);
      const treatedHits = binomialDraw(random, n, Math.min(0.95, Math.max(0.01, 0.12 + segmentTruth)));
      estimates.push(treatedHits / n - controlHits / n);
      const pc = controlHits / n;
      const pt = treatedHits / n;
      errors.push(Math.sqrt(pc * (1 - pc) / n + pt * (1 - pt) / n) || 0.01);
    }
    const fit = hierarchicalFit(estimates, errors);
    let alone = 0;
    let shared = 0;
    for (let j = 0; j < 6; j += 1) {
      alone += (estimates[j] - truth[j]) ** 2;
      shared += (fit.pooled[j] - truth[j]) ** 2;
    }
    if (shared < alone) pooledWins += 1;
  }
  assert.ok(pooledWins / runs < 0.85,
    `partial pooling won ${pooledWins}/${runs}, so the page cannot say the gap narrows`);
});

// ---------------------------------------------------------------------------
// Section 1's figure, whose claim is about identification rather than noise
// ---------------------------------------------------------------------------

test('an untargeted split reports the true uplift, to the nearest whole person', () => {
  /*
   * The sentence under that figure says a report and the truth agree when the
   * message goes out without regard to who is likely to respond. An earlier
   * version split the 480 people at random, which put a swing of two percentage
   * points on the reported number and had the figure contradicting the sentence
   * on first load. One person in 240 is 0.42 points, so that is the tolerance.
   */
  // Every baseline the six scenarios use, including the high ones a survey, a
  // reading room and a flock bring, where most of the population is
  // already-going.
  for (const baseline of [0.03, 0.041, 0.062, 0.118, 0.2, 0.74, 0.8, 0.86, 0.92]) {
    for (const uplift of [-0.015, -0.004, 0, 0.004, 0.01, 0.025, 0.04]) {
      const world = population(baseline, uplift, 0);
      const reported = world.treatedRate - world.controlRate;
      close(reported, world.trueUplift, 1 / 240 + 1e-9,
        `baseline ${baseline}, uplift ${uplift}`);
    }
  }
});

test('targeting the likely responders makes the report overstate the uplift', () => {
  const clean = population(0.062, 0.01, 0);
  const targeted = population(0.062, 0.01, 1);
  const reportOf = (w) => w.treatedRate - w.controlRate;
  assert.ok(reportOf(targeted) > reportOf(clean) + 0.02,
    `targeting only moved the report from ${reportOf(clean)} to ${reportOf(targeted)}`);
  assert.ok(targeted.trueUplift === clean.trueUplift, 'the truth should not have moved');
  // The overstatement has to grow with the targeting strength, not just appear.
  let previous = -Infinity;
  for (const strength of [0, 0.25, 0.5, 0.75, 1]) {
    const reported = reportOf(population(0.062, 0.01, strength));
    assert.ok(reported >= previous - 1e-9, `the report fell back at strength ${strength}`);
    previous = reported;
  }
});

test('the four kinds account for everybody and for the uplift', () => {
  for (const uplift of [-0.015, 0, 0.01, 0.04]) {
    const world = population(0.062, uplift, 0);
    const { going, persuadable, putOff, never } = world.counts;
    assert.equal(going + persuadable + putOff + never, 480, 'the population changed size');
    for (const value of [going, persuadable, putOff, never]) {
      assert.ok(value >= 0, 'a kind came out negative');
    }
    close(world.trueUplift, (persuadable - putOff) / 480, 1e-12, 'uplift from the counts');
  }
});

// ---------------------------------------------------------------------------
// What a small design can and cannot settle
// ---------------------------------------------------------------------------

test('the detectable effect is the uplift at which power reaches the target', () => {
  const design = { baseline: 0.86, ...allocate(2800, 0.5) };
  const mde = minimumDetectableEffect(design);
  close(power({ ...design, uplift: mde }), 0.8, 1e-3, 'power at the detectable effect');
  // Just under it the design falls short, just over it clears.
  assert.ok(power({ ...design, uplift: mde * 0.95 }) < 0.8);
  assert.ok(power({ ...design, uplift: mde * 1.05 }) > 0.8);
});

test('more animals, more seasons or more farms all lower the detectable effect', () => {
  const at = (n) => minimumDetectableEffect({ baseline: 0.86, ...allocate(n, 0.5) });
  const one = at(2800);
  assert.ok(at(2800 * 3) < one, 'three seasons did not help');
  assert.ok(at(2800 * 11) < at(2800 * 3), 'eleven farms did not beat three seasons');
  // Roughly the square-root rule: four times the animals halves the effect.
  close(at(2800 * 4) / one, 0.5, 0.03, 'the square-root rule');
});

test('one commercial flock cannot settle the supplement question alone', () => {
  /*
   * The number the livestock scenario's summary rests on. One farm of about
   * 2,800 ewes detects an uplift the size of its own break-even about half the
   * time, which is why the scenario is eleven farms rather than one.
   */
  const design = { baseline: 0.86, uplift: 2.4 / 95, ...allocate(2800, 0.5) };
  close(power(design), 0.51, 0.03, 'power on one flock');
  const group = { ...design, ...allocate(31000, 0.5) };
  assert.ok(power(group) > 0.99, 'the group should settle it comfortably');
  // And the detectable effect on one farm is well past what break-even needs.
  const mde = minimumDetectableEffect({ baseline: 0.86, ...allocate(2800, 0.5) });
  assert.ok(mde > 2.4 / 95, 'one farm should not reach its own break-even');
});

test('randomising whole mobs costs most of the sample', () => {
  // A mob of 400 with an intracluster correlation of 0.01 is a design effect
  // near five, so treating whole mobs throws away about four animals in five.
  close(clusterDesignEffect(400, 0.01), 4.99, 1e-9, 'design effect at 400 and 0.01');
  assert.equal(clusterDesignEffect(1, 0.5), 1, 'a group of one is not a group');
  assert.equal(clusterDesignEffect(400, 0), 1, 'no correlation, no penalty');
  assert.ok(clusterDesignEffect(400, 0.05) > clusterDesignEffect(400, 0.01));
  // Splitting within mobs is the same as having that many more animals.
  const blocked = minimumDetectableEffect({ baseline: 0.86, ...allocate(2800, 0.5) });
  const clustered = minimumDetectableEffect({
    baseline: 0.86, ...allocate(Math.round(2800 / clusterDesignEffect(400, 0.01)), 0.5) });
  assert.ok(clustered > blocked * 1.8, 'blocking should be worth far more than a rounding');
});

test('a design too small for any effect says so rather than guessing', () => {
  assert.equal(minimumDetectableEffect({ baseline: 0.86, ...allocate(8, 0.5) }), null);
  assert.ok(minimumDetectableEffect({ baseline: 0.86, ...allocate(600, 0.5) }) > 0);
});

// ---------------------------------------------------------------------------
// The race model, and the question a binary outcome cannot answer
// ---------------------------------------------------------------------------

test('the response rate is the share who come your way, less those still deciding', () => {
  // With no drifting off, everyone acts eventually.
  close(raceResponseRate(0.1, 0, 1e6), 1, 1e-9, 'no attrition, infinite window');
  // With a window of nothing, nobody has acted.
  close(raceResponseRate(0.1, 0.2, 0), 0, 1e-12, 'no window');
  // Given forever, you get the share who come your way rather than wander off.
  close(raceResponseRate(0.1, 0.3, 1e6), 0.25, 1e-9, 'infinite window');
  // And it only ever climbs as the window lengthens.
  let previous = -1;
  for (const window of [1, 2, 4, 8, 16, 32]) {
    const rate = raceResponseRate(0.05, 0.1, window);
    assert.ok(rate > previous, `the rate fell at a window of ${window}`);
    previous = rate;
  }
});

test('the timing density integrates to the response rate', () => {
  const [lambda, mu, window] = [0.06, 0.14, 9];
  const steps = 200000;
  let total = 0;
  for (let i = 0; i < steps; i += 1) {
    total += raceDensity((i + 0.5) * (window / steps), lambda, mu) * (window / steps);
  }
  close(total, raceResponseRate(lambda, mu, window), 1e-9, 'density against closed form');
});

test('simulated data lands on the rate and the wait the parameters imply', () => {
  const random = rng(41);
  const [lambda, mu, window, n] = [0.05, 0.12, 8, 60000];
  const data = simulateRace(random, { n, lambda, mu, window });
  const expected = raceResponseRate(lambda, mu, window);
  close(data.responded / n, expected, 4 * Math.sqrt(expected * (1 - expected) / n), 'simulated rate');
  const sorted = [...data.times].sort((a, b) => a - b);
  // The observed waits are exponential at rate lambda + mu, truncated at the
  // window, so their median is the truncated median rather than log(2)/(l+m).
  const cut = 1 - Math.exp(-(lambda + mu) * window);
  const expectedMedian = -Math.log(1 - cut / 2) / (lambda + mu);
  close(sorted[Math.floor(sorted.length / 2)], expectedMedian, 0.2, 'median observed wait');
});

test('the fit recovers both rates from censored data', () => {
  const random = rng(43);
  for (const [lambda, mu] of [[0.085, 0.55], [0.0225, 0.055], [0.04, 0.0]]) {
    const data = simulateRace(random, { n: 40000, lambda, mu, window: 8 });
    const fit = fitRace(data);
    close(fit.lambda, lambda, Math.max(0.004, lambda * 0.12), `lambda at ${lambda}/${mu}`);
    close(fit.mu, mu, Math.max(0.012, mu * 0.15), `mu at ${lambda}/${mu}`);
  }
});

test('two worlds agree at the window you measured and part company after it', () => {
  /*
   * The premise of the whole section. A keen but leaky population and a slow
   * but patient one give the same response rate at eight weeks, so no binary
   * test can separate them, and they give answers four points apart at twelve.
   */
  const keen = { lambda: 0.085, mu: 0.55 };
  const patient = { lambda: 0.0225, mu: 0.055 };
  const at = (world, window) => raceResponseRate(world.lambda, world.mu, window);
  close(at(keen, 8), at(patient, 8), 0.0015, 'the two worlds at the measured window');
  assert.ok(at(patient, 12) - at(keen, 12) > 0.04,
    'the two worlds should be four points apart by twelve weeks');
  // And the waits are what give it away, differing by a factor of about eight.
  assert.ok(raceMedianWait(patient.lambda, patient.mu)
    / raceMedianWait(keen.lambda, keen.mu) > 6, 'the waits should be far apart');
});

test('the fit predicts a window it never saw', () => {
  /*
   * The section's claim stated as a test: fit on eight weeks of data, predict
   * twelve, and land near the truth. This is the saved experiment.
   */
  const random = rng(47);
  for (const [lambda, mu] of [[0.085, 0.55], [0.0225, 0.055]]) {
    const data = simulateRace(random, { n: 30000, lambda, mu, window: 8 });
    const fit = fitRace(data);
    const predicted = raceResponseRate(fit.lambda, fit.mu, 12);
    close(predicted, raceResponseRate(lambda, mu, 12), 0.006, `extrapolation at ${lambda}/${mu}`);
  }
});

test('the extrapolation fails when the new condition changes the process', () => {
  /*
   * The honest half, and the reason this section is not a sales pitch. The
   * model predicts a longer window on the assumption that nothing else moves.
   * Send a reminder along with the extension, which lifts the rate of acting,
   * and the prediction falls short. A model that extrapolates is only ever
   * extrapolating within its own assumptions.
   */
  const random = rng(53);
  const [lambda, mu] = [0.0225, 0.055];
  const fit = fitRace(simulateRace(random, { n: 30000, lambda, mu, window: 8 }));
  const predicted = raceResponseRate(fit.lambda, fit.mu, 16);
  const withReminder = raceResponseRate(lambda * 1.8, mu, 16);
  assert.ok(withReminder - predicted > 0.05,
    `the reminder should break the prediction, gap was ${withReminder - predicted}`);
});

// ---------------------------------------------------------------------------
// The counterfactual section, whose claim is that the experiment identifies a
// range and nothing inside it
// ---------------------------------------------------------------------------

test('the persuaded share stays inside the Fréchet bounds', () => {
  /*
   * The bounds are what the whole section rests on, so they are checked
   * against their definition rather than against themselves: enumerate every
   * joint distribution on a fine grid that reproduces the two observed rates,
   * and confirm the extremes of the persuaded share are the claimed endpoints.
   */
  for (const p0 of [0.05, 0.3, 0.74, 0.8, 0.86]) {
    for (const uplift of [-0.03, 0, 0.004, 0.02, 0.09]) {
      const p1 = p0 + uplift;
      if (p1 <= 0 || p1 >= 1) continue;
      const { lower, upper } = fréchet(p0, p1);

      let gridLow = Infinity;
      let gridHigh = -Infinity;
      for (let i = 0; i <= 4000; i += 1) {
        const persuaded = i / 4000;
        const putOff = persuaded - uplift;
        // A joint exists only if all four cells are non-negative.
        const both = p0 - putOff;
        const neither = 1 - persuaded - putOff - both;
        if (putOff < -1e-12 || both < -1e-12 || neither < -1e-12) continue;
        gridLow = Math.min(gridLow, persuaded);
        gridHigh = Math.max(gridHigh, persuaded);
      }
      close(lower, gridLow, 1 / 4000 + 1e-9, `lower at p0 ${p0}, uplift ${uplift}`);
      close(upper, gridHigh, 1 / 4000 + 1e-9, `upper at p0 ${p0}, uplift ${uplift}`);
    }
  }
});

test('ruling out harm pins the strata to a point', () => {
  // t = 0 is the monotonicity assumption. It is the only position in the range
  // where the data and one assumption together give a single answer.
  for (const [p0, p1] of [[0.8, 0.82], [0.74, 0.76], [0.062, 0.08]]) {
    const { persuaded, putOff } = strataAt(p0, p1, 0);
    close(putOff, 0, 1e-15, `put off at t=0 for ${p0}`);
    close(persuaded, p1 - p0, 1e-15, `persuaded at t=0 for ${p0}`);
  }
});

test('the strata always reproduce the uplift that was observed', () => {
  // The figure's whole argument: the slider moves both bars and never the gap.
  for (const t of [0, 0.17, 0.5, 0.83, 1]) {
    const { persuaded, putOff } = strataAt(0.8, 0.82, t);
    close(persuaded - putOff, 0.02, 1e-14, `uplift preserved at t=${t}`);
  }
});

test('equal costs for harm and gain reproduce the page break-even rule', () => {
  /*
   * The tie to the rest of the page. Everything from section 3 onwards decides
   * by comparing the uplift with cost over value. That rule has to be exactly
   * what this module says when harming a case costs the same as helping one,
   * at every position in the range, or the new section contradicts the old.
   */
  for (const [cost, value] of [[0.95, 58], [1.1, 580], [3.2, 18], [2.4, 95]]) {
    const threshold = breakEvenUplift(cost, value);
    for (const p0 of [0.062, 0.74, 0.8]) {
      for (const uplift of [threshold / 2, threshold, threshold * 2, 0.05]) {
        const p1 = p0 + uplift;
        if (p1 >= 1) continue;
        for (const t of [0, 0.4, 1]) {
          const { persuaded, putOff } = strataAt(p0, p1, t);
          const net = netValue(persuaded, putOff, value, 1, cost);
          assert.equal(net >= -1e-12, uplift >= threshold - 1e-12,
            `kappa=1 disagreed with break-even at uplift ${uplift}, t ${t}`);
          close(net, value * uplift - cost, 1e-12, 'kappa=1 net value');
        }
      }
    }
  }
});

test('the flip point is where the recommendation actually changes sign', () => {
  // The reading service's own numbers, with harm at twice a gain.
  const [p0, p1, value, cost, kappa] = [0.8, 0.82, 58, 0.95, 2];
  const flip = flipShare(p0, p1, value, kappa, cost);
  close(flip, 0.0236206896551724, 1e-12, 'flip share');
  const at = (share) => netValue(share, share - 0.02, value, kappa, cost);
  assert.ok(at(flip - 1e-4) > 0, 'just below the flip should still pay');
  assert.ok(at(flip + 1e-4) < 0, 'just above the flip should not pay');
  close(at(flip), 0, 1e-12, 'net value at the flip');
});

test('the data leave the decision open inside the range', () => {
  /*
   * The sentence the section exists to earn. At the reading service's prices
   * and harm at twice a gain, the recommendation changes inside a range the
   * experiment cannot narrow, and almost all of that range says hold.
   */
  const open = verdictAcross(0.8, 0.82, 58, 2, 0.95);
  assert.equal(open.settled, false, 'the decision should not be settled');
  assert.ok(open.flip !== null, 'the flip should fall inside the range');
  assert.ok(open.rollOutFraction < 0.03,
    `only a sliver should say roll out, got ${open.rollOutFraction}`);

  // With harm and gain priced the same, the same experiment settles it.
  const closed = verdictAcross(0.8, 0.82, 58, 1, 0.95);
  assert.equal(closed.settled, true, 'kappa=1 should settle the decision');
  assert.equal(closed.flip, null, 'kappa=1 has no flip point');
});

test('more data sharpens the range endpoints and never narrows the range', () => {
  /*
   * The headline claim, pinned rather than asserted. As the experiment grows,
   * both endpoints become sharply known and the distance between them holds at
   * the closed-form width. That is what a partially identified parameter does,
   * and it is the reason a prior inside the range never washes out.
   */
  const truth = { p0: 0.8, p1: 0.82 };
  const exact = fréchet(truth.p0, truth.p1).width;
  let previousSd = Infinity;
  for (const n of [100, 10000, 1000000]) {
    const random = rng(11);
    const control = armPosterior(Math.round(truth.p0 * n), n);
    const treated = armPosterior(Math.round(truth.p1 * n), n);
    const post = boundsPosterior(
      () => [betaDraw(random, control.a, control.b), betaDraw(random, treated.a, treated.b)],
      4000,
    );
    assert.ok(post.lowerSd < previousSd,
      `endpoint uncertainty should fall with n, ${post.lowerSd} at n=${n}`);
    previousSd = post.lowerSd;
    close(post.widthMean, exact, 0.02, `range width at n=${n}`);
  }
  assert.ok(previousSd < 1e-3, `endpoints should be sharp by n=1e6, got ${previousSd}`);
});
