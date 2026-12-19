/*
 * A competing-risks race, which is the smallest process model that earns its
 * place on this page.
 *
 * Every other section treats a response as a coin flip. That throws away when
 * people responded, and when is where the answer to "should we leave this open
 * longer" lives. Here each person is doing two things at once: moving towards
 * acting, at rate lambda, and drifting out of consideration, at rate mu.
 * Whichever happens first is what you observe, and only within the window you
 * were watching.
 *
 *   density of acting at time t   =  lambda * exp(-(lambda + mu) t)
 *   chance of acting by time T    =  lambda/(lambda+mu) * (1 - exp(-(lambda+mu) T))
 *
 * Plain reading: of the people who ever leave the fence, a share lambda/(lambda
 * + mu) come down on your side, and the rest wander off. The sum lambda + mu is
 * how fast people leave the fence at all.
 *
 * Two parameter sets can give the same response rate at eight weeks and
 * completely different answers at twelve, which is the point of the section and
 * is what a binary outcome structurally cannot see.
 *
 * The likelihood here is tractable, so this is fitted directly rather than by
 * simulation. Say so on the page: a plain A/B test does not need simulation
 * based inference, and claiming otherwise would be selling something. SBI
 * earns its place once the model carries the structure that is really there,
 * which is person-level variation in both rates, several competing exits, a
 * window that differs by person, and contaminant responses. At that point you
 * can still simulate the process and no longer integrate it.
 */

/** The chance a person acts before the window closes. */
export function raceResponseRate(lambda, mu, window) {
  const total = lambda + mu;
  if (total <= 0) return 0;
  return (lambda / total) * (1 - Math.exp(-total * window));
}

/** When the people who do act, act. Integrates to raceResponseRate over the window. */
export function raceDensity(time, lambda, mu) {
  return lambda * Math.exp(-(lambda + mu) * time);
}

/** The wait by which half of everyone has left the fence, one way or the other. */
export function raceMedianWait(lambda, mu) {
  const total = lambda + mu;
  return total > 0 ? Math.log(2) / total : Infinity;
}

/**
 * One group of people watched for a window, returning when each responder acted.
 *
 * Draws a time to act and a time to drift off for every person and keeps
 * whichever came first, so the simulated data carries the same censoring a real
 * study does: people who had not acted by the close are not failures, they are
 * unfinished.
 */
export function simulateRace(random, { n, lambda, mu, window }) {
  const times = [];
  for (let i = 0; i < n; i += 1) {
    const acts = -Math.log(1 - random()) / lambda;
    const leaves = mu > 0 ? -Math.log(1 - random()) / mu : Infinity;
    if (acts < leaves && acts <= window) times.push(acts);
  }
  return { n, times, window, responded: times.length };
}

/*
 * Fitted on a grid in the sum and the share rather than in lambda and mu.
 *
 *   s = lambda + mu   how fast people leave the fence
 *   p = lambda / s    the share who leave it in your direction
 *
 * Those two are close to orthogonal: s is pinned by the observed waiting times
 * and p by how many responded at all, so a grid finds the maximum without the
 * long diagonal ridge that lambda and mu produce. The grid is coarse then
 * refined, which is the same approach the hierarchical fit uses and for the
 * same reason, that the maximum often sits against a boundary.
 */
export function fitRace({ n, times, window }, { grid = 90 } = {}) {
  const responded = times.length;
  const total = times.reduce((sum, t) => sum + t, 0);

  const logLikelihood = (s, p) => {
    if (!(s > 0) || !(p > 0) || p >= 1) return -Infinity;
    const acted = p * (1 - Math.exp(-s * window));
    if (!(acted > 0) || acted >= 1) return -Infinity;
    return responded * Math.log(p * s) - s * total
      + (n - responded) * Math.log(1 - acted);
  };

  let best = { value: -Infinity, s: 1 / window, p: Math.max(1e-6, responded / Math.max(1, n)) };
  const search = (sLow, sHigh, pLow, pHigh, steps) => {
    for (let i = 0; i <= steps; i += 1) {
      const s = sLow * Math.pow(sHigh / sLow, i / steps);
      for (let j = 0; j <= steps; j += 1) {
        const p = pLow + ((pHigh - pLow) * j) / steps;
        const value = logLikelihood(s, p);
        if (value > best.value) best = { value, s, p };
      }
    }
  };

  search(0.002 / window, 60 / window, 1e-4, 0.9999, grid);
  // Two refinements inside the winning cell, which is what takes the estimate
  // from the grid's resolution down to something worth printing.
  for (const shrink of [8, 64]) {
    const span = Math.pow(60 / 0.002, 1 / grid) ** 2;
    search(best.s / span, best.s * span,
      Math.max(1e-6, best.p - 1 / shrink), Math.min(0.999999, best.p + 1 / shrink), 24);
  }

  const lambda = best.p * best.s;
  const mu = best.s - lambda;
  return { lambda, mu, sum: best.s, share: best.p, logLikelihood: best.value };
}
