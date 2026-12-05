# SPDX-License-Identifier: GPL-2.0-or-later
# Derived from sft 2.4, (c) Joe Houpt and Leslie Blaha, GPL (>= 2). See LICENSE.
#
# The published AND capacity estimator: Nelson-Aalen C_AND and the
# Houpt-Townsend UCIP test.
#
# This is a base-R port of sft 2.4 (Houpt & Blaha, CRAN): estimateNAK
# (R/NA-UCIP.R), estimateUCIPand, capacity.and (R/CapacityNA.R) and ucip.test
# with OR = FALSE (R/ucipTest.R). sft is GPL-2+, so anything built on this file
# has to stay GPL-compatible and credit Houpt and Blaha.
#
# Ported rather than depended on because the page runs R under WebAssembly and
# installs only jsonlite. sft 2.4 is in the webR wasm repo and NeedsCompilation
# is no, so it would load -- but it pulls fda, fds, deSolve, Matrix, SuppDists,
# rainbow and pcaPP with it, which is a large addition to first paint for three
# functions. tools/check_sft_port.R holds the port to sft's own output on a
# fixed dataset, so the dependency is traded for a test rather than dropped.
#
# Why this is what the page reports, in place of the Beta-grid estimator in
# capacity.R. Measured on 400 null replications per cell (no capacity effect at
# all, so every verdict is a false positive), at 24 target-present trials per
# condition:
#
#   Beta grid (capacity.R)            22.5% false verdicts, all "super"
#   shifted-lognormal F, honest n      3.5%
#   Nelson-Aalen + Houpt-Townsend      6.8%
#
# and on 100 replications with a real 0.7x per-channel cost, the rate at which
# each one finds it:
#
#   n/condition                        24     60    100
#   Beta grid                          13%    46%    68%
#   shifted-lognormal F                21%    44%    62%
#   Nelson-Aalen + Houpt-Townsend      22%    58%    77%
#
# So the published pair is both near-nominal at the quick session's trial count
# and the most sensitive of the three. The sweeps are in
# capacity-lab/data/sweeps.json; the diagnosis of why the Beta grid fails
# upward is in capacity-lab/index.html section 5.
#
# The cost of the switch is that C(t) here is a point curve with no uncertainty
# band. That is the page's existing decision (2026-12-03, Murray: no credible
# intervals on C(t)), so nothing is lost at the page that was being shown.

# ------------------------------------------------------------------ estimator

#' Nelson-Aalen estimate of the cumulative reverse hazard
#'
#' @param rts Response times in seconds.
#' @return list(K, Var): step functions of t, both `right = TRUE`.
#'
#' K(t) estimates log F(t). With G_i the number of response times at or before
#' the i-th sorted one, K(t) is minus the sum of 1 / G_i over every response at
#' or after t. So K is 0 past the slowest response and falls to
#' -(1 + 1/2 + ... + 1/n) below the fastest. That lower bound is the reason this
#' estimator does not blow up at the fast end the way log of a Beta posterior
#' mean does: it is finite everywhere by construction.
nelson_aalen_K <- function(rts) {
  rts <- sort(rts)
  n <- length(rts)
  if (n < 2L) stop("need at least 2 response times")
  G <- vapply(rts, function(x) sum(rts <= x), integer(1))
  list(
    K = stats::stepfun(rts, c(rev(-cumsum(rev(1 / G))), 0), right = TRUE),
    Var = stats::stepfun(rts, c(rev(cumsum(rev(1 / G^2))), 0), right = TRUE)
  )
}

#' The UCIP-AND prediction, K_A(t) + K_B(t)
#'
#' Summed on the pooled single-target response times and then re-stepped, which
#' is what sft:::estimateUCIPand does. Summing the two step functions pointwise
#' at arbitrary t gives the same values; the re-stepping is kept so the port and
#' the package agree exactly rather than nearly.
ucip_and_K <- function(rt_a, rt_b) {
  all_rt <- sort(c(rt_a, rt_b))
  Ks <- nelson_aalen_K(rt_a)$K(all_rt) + nelson_aalen_K(rt_b)$K(all_rt)
  Vs <- nelson_aalen_K(rt_a)$Var(all_rt) + nelson_aalen_K(rt_b)$Var(all_rt)
  list(
    K = stats::stepfun(all_rt, c(Ks, 0), right = TRUE),
    Var = stats::stepfun(all_rt, c(Vs, 0), right = TRUE)
  )
}

#' The Houpt-Townsend UCIP-AND test
#'
#' @param rt Named list with elements AB, A and B.
#' @return list(numer, variance, z, p).
#'
#' At every response in the pooled data, G_c is how many responses in condition
#' c have happened by then and the weight is
#' W = G_AB (G_A + G_B) / (G_AB + G_A + G_B). Each joint response subtracts
#' W / G_AB and each single-target response adds W / G_A or W / G_B; the
#' variance is the sum of the squared terms. z is negative for limited capacity
#' and positive for super, checked against a simulated system in
#' tests/test_capacity.R rather than argued from the algebra.
#'
#' Note what the counts mean here: the statistic is built from G alone, so
#' anything handed to it as a trial is believed to be one. That is exactly why
#' feeding it pseudo-observations is not an option -- see the resampling lab.
ucip_test_and <- function(rt) {
  cond <- rep(c(1L, 2L, 3L), lengths(rt[c("AB", "A", "B")]))
  all_rt <- c(rt$AB, rt$A, rt$B)
  ord <- order(all_rt)
  tvec <- all_rt[ord]
  cond_s <- cond[ord]

  G <- rbind(
    vapply(tvec, function(t) sum(rt$AB <= t), integer(1)),
    vapply(tvec, function(t) sum(rt$A <= t), integer(1)),
    vapply(tvec, function(t) sum(rt$B <= t), integer(1))
  )
  W <- G[1, ] * (G[2, ] + G[3, ]) / colSums(G)

  term <- function(i) W[cond_s == i] / G[i, cond_s == i]
  numer <- -sum(term(1L)) + sum(term(2L)) + sum(term(3L))
  variance <- sum(term(1L)^2) + sum(term(2L)^2) + sum(term(3L)^2)
  z <- numer / sqrt(variance)
  list(numer = numer, variance = variance, z = z,
       p = 2 * min(stats::pnorm(z), 1 - stats::pnorm(z)))
}

#' C_AND(t) where all three conditions have data
#'
#' @param rt Named list with elements AB, A and B.
#' @param full Return every observed time instead of the drawable support.
#' @return Data frame of time, K_pred, K_joint and C.
#'
#' C_AND(t) = (K_A + K_B) / K_AB. Both numerator and denominator are negative,
#' so C is positive, and UCIP is 1.
#'
#' The support is the range over which all three conditions have responded at
#' least once and not yet responded on every trial. Outside it the curve is an
#' edge effect of the estimator rather than a statement about capacity, and both
#' ends showed it on the page: below the slowest of the three fastest responses
#' a condition's K sits pinned at its floor, -(1 + 1/2 + ... + 1/n), which threw
#' a spike of 2.15 onto the first drawn point and squashed the rest of the curve
#' into the middle of the axis; above the fastest of the three slowest, a
#' condition's K has reached 0 and C collapses to a flat run at 0 that reads as
#' severe limited capacity.
#'
#' sft returns the full range and leaves the choice to the caller, so `full =
#' TRUE` reproduces it and tools/check_sft_port.R compares on that. Trimming
#' changes only what is drawn. The verdict comes from ucip_test_and, which uses
#' every observation either way.
capacity_and_curve <- function(rt, full = FALSE) {
  times <- sort(unique(c(rt$AB, rt$A, rt$B)))
  K_joint <- nelson_aalen_K(rt$AB)$K(times)
  K_pred <- ucip_and_K(rt$A, rt$B)$K(times)
  C <- K_pred / K_joint
  C[!is.finite(C)] <- NA
  out <- data.frame(time = times, K_pred = K_pred, K_joint = K_joint, C = C,
                    row.names = NULL)

  keep <- is.finite(out$C)
  if (!full) {
    for (x in rt[c("A", "B", "AB")])
      keep <- keep & times >= min(x) & times < max(x)
  }
  out[keep, ]
}

#' Empirical CDFs and the independence prediction
#'
#' The partner of the point estimator: plain empirical CDFs, where capacity.R's
#' `capacity_curves` returned Beta posterior means. The figure and the verdict
#' have to come out of the same estimator or the panel shows one thing and
#' concludes another, and this estimator has no posterior.
#'
#' Independence gives the joint CDF as a product, F_AB = F_A x F_B. That is the
#' arithmetic the walkthrough's capacity stage exists to teach.
capacity_and_cdfs <- function(rt, times) {
  ecdf_at <- function(x) vapply(times, function(t) mean(x <= t), numeric(1))
  F_A <- ecdf_at(rt$A)
  F_B <- ecdf_at(rt$B)
  data.frame(time = times, F_A = F_A, F_B = F_B,
             F_joint = ecdf_at(rt$AB), F_pred = F_A * F_B, row.names = NULL)
}

# ---------------------------------------------------------------- entry point

#' The categorical verdict
#'
#' "abstain" is a conclusion, not a failure. At the quick session's 24 trials per
#' condition it is the expected answer for anything short of a large effect, and
#' the sweep above says so: a real 0.7x cost is found 22% of the time there.
capacity_classic_verdict <- function(test, alpha = 0.05) {
  if (!is.finite(test$z) || test$p >= alpha) return("abstain")
  if (test$z > 0) "super" else "limited"
}

#' Fit the published AND capacity estimator to one participant's detection data
#'
#' @param data Data frame with `rt` in seconds and `condition` in A, B, AB.
#'   Correct target-present trials only -- an error has no race to time.
#' @param alpha Two-sided level for the UCIP test.
#' @return A list with `curve` (time and C), `curves` (the CDFs the figure draws
#'   beside it), `test`, `verdict`, `n_trials` and `alpha`. `n_trials` is shaped
#'   like capacity.R's so `capacity_shortfall` reads either fit.
#'
#' No time grid and no trimming. The Beta-grid fit placed a 12-point grid on the
#' 0.10-0.90 quantiles because F pinned at 0 or 1 made its hazard 0 or infinite;
#' K(t) is bounded below, so this estimator is evaluated at every observed
#' response and the curve covers the whole range it can.
capacity_classic_fit <- function(data, alpha = 0.05) {
  needed <- c("A", "B", "AB")
  present <- intersect(needed, unique(data$condition))
  if (length(present) < length(needed))
    stop("missing conditions: ", paste(setdiff(needed, present), collapse = ", "))

  rt <- lapply(setNames(needed, needed),
               function(c) data$rt[data$condition == c & is.finite(data$rt)])
  if (any(lengths(rt) < 2L))
    stop("need at least 2 response times per condition")

  curve <- capacity_and_curve(rt)
  test <- ucip_test_and(rt)

  list(
    curve = curve,
    curves = capacity_and_cdfs(rt, curve$time),
    test = test,
    verdict = capacity_classic_verdict(test, alpha = alpha),
    n_trials = setNames(lengths(rt)[needed], needed),
    task_type = "AND",
    alpha = alpha
  )
}

#' @export
print.capacity_classic_fit <- function(x, ...) print(unclass(x))
