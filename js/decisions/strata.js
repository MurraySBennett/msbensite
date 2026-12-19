/*
 * What the uplift cannot tell you, and what it costs not to know.
 *
 * Every other module on this page works on the difference between two response
 * rates. This one works on the thing underneath it. Each case has two futures,
 * one where the change reached it and one where it did not, and an experiment
 * observes exactly one of them per case. The uplift is the share the change
 * persuaded minus the share it put off, so the data pin that difference and
 * neither of its two terms.
 *
 * The gap is not small. At a baseline of 80% and an uplift of two points the
 * persuaded share can be anything from 0.02 to 0.20, with the put-off share
 * trailing two points behind it. "Rescued one case in fifty and harmed nobody"
 * and "rescued one in five and harmed almost as many" are the same observation,
 * at any sample size, for ever.
 *
 * That only becomes a decision once harming a case costs more than failing to
 * help one, which it usually does. `netValue` carries that asymmetry and
 * reduces to the page's existing break-even rule when the two cost the same,
 * which is the check tying this module to the rest.
 *
 * Nothing here is sampled. The bounds are closed form and so is the flip point,
 * so the figures move smoothly under a slider rather than shimmering.
 */

/**
 * The range of persuaded shares consistent with two observed response rates.
 *
 * These are the Fréchet–Hoeffding bounds on a joint distribution whose two
 * margins you know. The persuaded share cannot be smaller than the uplift,
 * because the put-off share cannot be negative, and it cannot exceed either the
 * treated response rate or the share who would not have responded anyway,
 * because there is nobody else left to persuade.
 */
export function fréchet(p0, p1) {
  const uplift = p1 - p0;
  const lower = Math.max(0, uplift);
  const upper = Math.min(p1, 1 - p0);
  return { lower, upper, uplift, width: Math.max(0, upper - lower) };
}

/**
 * The strata at a chosen position across that range.
 *
 * `t` runs 0 to 1 and is the reader's assumption, not the data's. At t = 0 the
 * put-off share is exactly zero, which is the assumption that the change never
 * harms anybody. It is the one assumption that pins the strata to a point, and
 * naming it is the point of the slider: a reader who believes an AI suggestion
 * cannot talk somebody out of a correct call is choosing t = 0, and the
 * experiment will never argue.
 */
export function strataAt(p0, p1, t) {
  const { lower, upper, uplift } = fréchet(p0, p1);
  const persuaded = lower + Math.min(1, Math.max(0, t)) * Math.max(0, upper - lower);
  return { persuaded, putOff: Math.max(0, persuaded - uplift), uplift };
}

/**
 * Value per case, with harm priced separately from gain.
 *
 * `kappa` is what harming one case costs in units of helping one. At kappa = 1
 * only the net matters and this is the page's existing arithmetic written in
 * terms of the strata. Above 1 the two terms stop cancelling, and because the
 * put-off share rises with the persuaded share, a change that helped more
 * people can be worth less.
 */
export function netValue(persuaded, putOff, value, kappa, cost) {
  return value * (persuaded - kappa * putOff) - cost;
}

/**
 * The persuaded share at which the recommendation turns over.
 *
 * Substituting putOff = persuaded - uplift into netValue and solving for zero
 * gives uplift*kappa - persuaded*(kappa - 1) = cost/value. At kappa = 1 the
 * persuaded share drops out entirely, which is why the rest of the page never
 * had to know it: the decision then rests on the uplift alone. Returns null in
 * that case, because there is no flip to find.
 */
export function flipShare(p0, p1, value, kappa, cost) {
  if (kappa === 1) return null;
  const uplift = p1 - p0;
  return (uplift * kappa - cost / value) / (kappa - 1);
}

/**
 * Where the data leave the decision, read across the whole identified range.
 *
 * Returns the recommendation at each end of the range and, when they disagree,
 * the share where it changes and how much of the range falls on each side. A
 * decision that is the same at both ends is one the data settle. A decision
 * that changes inside the range is one no amount of this experiment will.
 */
export function verdictAcross(p0, p1, value, kappa, cost) {
  const { lower, upper, width } = fréchet(p0, p1);
  const at = (share) => netValue(share, Math.max(0, share - (p1 - p0)), value, kappa, cost);
  const atLower = at(lower);
  const atUpper = at(upper);
  const settled = (atLower >= 0) === (atUpper >= 0);
  const flip = flipShare(p0, p1, value, kappa, cost);
  const inside = flip !== null && flip > lower && flip < upper;
  return {
    lower, upper, width,
    valueAtLower: atLower,
    valueAtUpper: atUpper,
    settled,
    flip: inside ? flip : null,
    // The share of the range that says roll out. Undefined when nothing flips,
    // in which case the whole range agrees and this is 1 or 0.
    rollOutFraction: inside
      ? (atLower >= 0 ? (flip - lower) / width : (upper - flip) / width)
      : (atLower >= 0 ? 1 : 0),
  };
}

/**
 * The range's endpoints as the experiment learns them.
 *
 * Section 3 already holds a Beta posterior per arm. Pushing draws from those
 * through the bounds gives a posterior over where the range starts and ends.
 * It is worth watching as the sample grows, because the two endpoints become
 * sharply known while the distance between them does not move: the data
 * identify the range and never anything inside it. `rngPair` supplies the two
 * rates, so the caller owns the sampling and this stays deterministic.
 */
export function boundsPosterior(sampleRates, draws) {
  const lowers = new Float64Array(draws);
  const uppers = new Float64Array(draws);
  for (let i = 0; i < draws; i += 1) {
    const [p0, p1] = sampleRates(i);
    const { lower, upper } = fréchet(p0, p1);
    lowers[i] = lower;
    uppers[i] = upper;
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = (xs, m) => Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  const lowerMean = mean(lowers);
  const upperMean = mean(uppers);
  return {
    lowerMean,
    upperMean,
    lowerSd: sd(lowers, lowerMean),
    upperSd: sd(uppers, upperMean),
    widthMean: upperMean - lowerMean,
  };
}
