# Bayesian workload capacity, Stage 1.
#
# Vendored from ~/projects/bayesian-capacity (R/utils_sequential.R:34-115 and
# R/integrated_capacity.R:27-70) rather than depended on: that project is not an
# installable package -- its modules are source()d through pipeline/00_setup.R --
# and the browser needs the source text anyway. Function names are kept identical
# to upstream so the two can be diffed when upstream moves.
#
# Only Stage 1 is here. Stage 2 (brms/cmdstanr discrete-time hazard splines) has
# never been run upstream and could not run in WebAssembly regardless.
#
# What it does: an independent Beta(1,1) prior on F(t) = P(RT <= t) at each point
# of a time grid, updated conjugately by the Bernoulli indicator I(RT <= t), then
# Monte Carlo draws of the capacity coefficient from those Beta posteriors. Base R
# only -- rbeta, matrix arithmetic, quantile.
#
# The reason this is here instead of sft::capacity.or is that sft returns a point
# curve with no uncertainty. At 20 trials per condition a point curve says nothing
# about whether it should be believed, and that is the whole question.

# Defaults, matching upstream pipeline/00_setup.R. EPSILON and DELTA are margins
# on the C scale; PROB_THRESHOLD is the posterior probability a verdict needs.
EPSILON <- 0.10
PROB_THRESHOLD <- 0.95
DELTA <- 0.20

# ---------------------------------------------------------------- state

#' Initialise a sequential capacity state
#'
#' @param time_grid Times at which F(t) is tracked, in seconds.
#' @param conditions Condition labels. OR capacity needs A, B, AB; the absence
#'   contrast additionally needs NN.
#' @param task_type "OR" or "AND".
#'
#' The state is a pair of Beta shape matrices, so updating is addition and
#' nothing needs re-fitting as trials arrive. That is what lets the demo redraw
#' the band after every block instead of at the end.
init_sequential_state <- function(time_grid,
                                  conditions = c("A", "B", "AB"),
                                  alpha_prior = 1, beta_prior = 1,
                                  task_type = "OR") {
  n_t <- length(time_grid); n_c <- length(conditions)
  list(
    time_grid = time_grid,
    conditions = conditions,
    alpha = matrix(alpha_prior, n_c, n_t, dimnames = list(conditions, NULL)),
    beta = matrix(beta_prior, n_c, n_t, dimnames = list(conditions, NULL)),
    n_trials = setNames(integer(n_c), conditions),
    task_type = task_type
  )
}

#' Update the state with a batch of response times
#'
#' @param new_data Data frame with columns `rt` (seconds) and `condition`.
#'   Correct target-present trials only -- an error has no race to time.
update_sequential_state <- function(state, new_data) {
  if (!all(c("rt", "condition") %in% names(new_data)))
    stop("new_data must have columns: rt, condition")
  for (cond in unique(new_data$condition)) {
    if (!cond %in% state$conditions) next
    rts <- new_data$rt[new_data$condition == cond]
    n <- length(rts)
    state$n_trials[cond] <- state$n_trials[cond] + n
    k <- sapply(state$time_grid, function(t) sum(rts <= t))
    state$alpha[cond, ] <- state$alpha[cond, ] + k
    state$beta[cond, ] <- state$beta[cond, ] + (n - k)
  }
  state
}

# ---------------------------------------------------------------- posterior

#' Posterior draws of the capacity coefficient
#'
#' @param which "target" uses the AB condition; "absence" uses NN.
#' @param monotone Force each posterior draw of F to be non-decreasing. Off by
#'   default to match upstream's seeded outputs; it matters only for sup-norm
#'   functionals, not for the averaged ones used here.
#' @return list(C, D): draws x timepoints matrices of the capacity coefficient
#'   and of the raw integrated-hazard difference.
#'
#' OR and AND are different functionals of the same Beta posteriors, and both are
#' oriented so that UCIP is 1 and super-capacity is above 1:
#'
#'   OR  uses the cumulative hazard         H(t) = -log(1 - F(t))
#'       C_OR(t)  = H_AB / (H_A + H_B)
#'   AND uses the cumulative reverse hazard K(t) =  log F(t)
#'       C_AND(t) = (K_A + K_B) / K_AB
#'
#' The sum moves from denominator to numerator between the two; getting that
#' backwards silently flips every verdict, so tests/test_capacity.R checks each
#' against a simulated UCIP system where the true value is exactly 1.
sample_capacity_posterior <- function(state, n_samples = 2000,
                                      which = c("target", "absence"),
                                      monotone = FALSE) {
  which <- match.arg(which)
  n_t <- length(state$time_grid)
  eps <- 1e-10

  draw <- function(cond) {
    th <- matrix(rbeta(n_samples * n_t,
                       rep(state$alpha[cond, ], each = n_samples),
                       rep(state$beta[cond, ], each = n_samples)),
                 nrow = n_samples, ncol = n_t)
    if (isTRUE(monotone) && n_t > 1) th <- t(apply(th, 1, cummax))
    pmin(pmax(th, eps), 1 - eps)
  }

  F_A <- draw("A"); F_B <- draw("B")
  F_num <- if (which == "target") draw("AB") else draw("NN")

  if (identical(state$task_type, "AND")) {
    K <- function(f) log(pmax(f, 1e-6))
    num <- K(F_A) + K(F_B)
    denom <- K(F_num)
  } else {
    H <- function(f) -log(pmax(1 - f, 1e-6))
    num <- H(F_num)
    denom <- H(F_A) + H(F_B)
  }

  C <- num / denom
  C[abs(denom) < 1e-6 | !is.finite(C)] <- NA
  list(C = C, D = num - denom)
}

#' Posterior-mean CDFs and the independence prediction, on the state's grid
#'
#' What the results figure draws beside C(t): each channel's F(t), the joint
#' condition's F(t), and the F the two channels predict for the joint one if
#' they are independent. AND gives that prediction directly as a product,
#' F_AB = F_A x F_B, which is the arithmetic the walkthrough's capacity stage
#' exists to teach; OR takes the complement form.
#'
#' These are posterior means of the same per-timepoint Beta posteriors the
#' capacity coefficient is built from, alpha / (alpha + beta), rather than raw
#' empirical CDFs. A raw ECDF would disagree with them in the tails, where the
#' prior is doing the work, and the figure would then be showing one thing
#' while the verdict beneath it came from another.
#'
#' @param joint Condition supplying the joint curve: "AB" for the target
#'   contrast, "NN" for the absence one.
capacity_curves <- function(state, joint = "AB") {
  if (!joint %in% state$conditions)
    stop("joint condition not in state: ", joint)
  Fhat <- state$alpha / (state$alpha + state$beta)
  pred <- if (identical(state$task_type, "AND")) {
    Fhat["A", ] * Fhat["B", ]
  } else {
    1 - (1 - Fhat["A", ]) * (1 - Fhat["B", ])
  }
  data.frame(
    time = state$time_grid,
    F_A = as.numeric(Fhat["A", ]),
    F_B = as.numeric(Fhat["B", ]),
    F_joint = as.numeric(Fhat[joint, ]),
    F_pred = as.numeric(pred),
    row.names = NULL
  )
}

#' Pointwise posterior summary of the capacity curve
summarize_sequential_posterior <- function(state, n_samples = 2000,
                                           eps = EPSILON,
                                           which = "target") {
  d <- sample_capacity_posterior(state, n_samples, which)
  C <- d$C
  data.frame(
    time = state$time_grid,
    n_trials = sum(state$n_trials),
    mean_C = colMeans(C, na.rm = TRUE),
    lower = apply(C, 2, quantile, 0.025, na.rm = TRUE),
    upper = apply(C, 2, quantile, 0.975, na.rm = TRUE),
    p_limited = colMeans(C < 1 - eps, na.rm = TRUE),
    p_super = colMeans(C > 1 + eps, na.rm = TRUE),
    p_ucip = colMeans(abs(C - 1) <= eps, na.rm = TRUE),
    row.names = NULL
  )
}

# ---------------------------------------------------------------- decision

#' Collapse the capacity curve to the integrated decision statistic
#'
#' Direction and equivalence share one margin `delta` on the C scale, so a small
#' bias-driven deviation cannot trigger a directional call -- it can only land in
#' "ucip" or leave the question open.
capacity_statistic <- function(draws, delta = DELTA) {
  C <- draws$C; D <- draws$D
  sdev <- rowMeans(C - 1, na.rm = TRUE)       # signed integrated deviation
  adev <- rowMeans(abs(C - 1), na.rm = TRUE)  # unsigned
  D_bar <- rowMeans(D, na.rm = TRUE)
  list(
    # Hazard-difference scale: the raw quantity Houpt-Townsend's Cz standardises.
    D_mean = mean(D_bar, na.rm = TRUE),
    D_lower = as.numeric(quantile(D_bar, 0.025, na.rm = TRUE)),
    D_upper = as.numeric(quantile(D_bar, 0.975, na.rm = TRUE)),
    z_bayes = mean(D_bar, na.rm = TRUE) / sd(D_bar, na.rm = TRUE),
    # C scale: the interpretable one, where UCIP is 0 and the margin `delta`
    # lives. Upstream returns only the mean here; the interval is added so a
    # caller cannot pair this point estimate with the hazard-scale interval
    # above. They are different quantities and will not bracket each other.
    dev_mean = mean(sdev, na.rm = TRUE),
    dev_lower = as.numeric(quantile(sdev, 0.025, na.rm = TRUE)),
    dev_upper = as.numeric(quantile(sdev, 0.975, na.rm = TRUE)),
    p_limited = mean(sdev < -delta, na.rm = TRUE),
    p_super = mean(sdev > delta, na.rm = TRUE),
    p_ucip = mean(adev < delta, na.rm = TRUE)
  )
}

#' The categorical verdict
#'
#' "abstain" is a conclusion, not a failure: it says the data do not resolve the
#' question at this margin and threshold. At the trial counts this walkthrough
#' collects by default, it is the expected answer.
capacity_verdict <- function(s, tau = PROB_THRESHOLD) {
  if (s$p_super >= tau) "super"
  else if (s$p_limited >= tau) "limited"
  else if (s$p_ucip >= tau) "ucip"
  else "abstain"
}

# ---------------------------------------------------------------- entry point

#' Fit Bayesian capacity to one participant's detection data
#'
#' @param data Data frame with `rt` (seconds) and `condition` in A, B, AB (and
#'   NN for the absence contrast). Correct target-present trials only.
#' @param task_type "OR" or "AND".
#' @param n_grid Number of quantile-spaced time points.
#' @return A list with the pointwise `curve`, the integrated `stat`, the
#'   `verdict`, and the per-condition trial counts.
#'
#' The grid is placed at quantiles of the observed RTs rather than on a fixed
#' absolute window. A fixed window is the known defect in upstream's k-of-n
#' script (pipeline/45_kofn_identifiability.R:32-36), where it confounds the
#' generator with the window position; quantile spacing avoids inheriting it.
capacity_fit <- function(data, task_type = "AND", n_grid = 12,
                         n_samples = 2000, delta = DELTA,
                         tau = PROB_THRESHOLD, which = "target") {
  needed <- if (which == "absence") c("A", "B", "NN") else c("A", "B", "AB")
  present <- intersect(needed, unique(data$condition))
  if (length(present) < length(needed))
    stop("missing conditions: ", paste(setdiff(needed, present), collapse = ", "))

  conds <- unique(c("A", "B", "AB", if (which == "absence") "NN"))
  conds <- intersect(conds, unique(data$condition))

  # Trim the outer tails: F(t) pinned at 0 or 1 contributes a hazard of 0 or Inf
  # and nothing about capacity.
  grid <- as.numeric(quantile(data$rt, seq(0.1, 0.9, length.out = n_grid),
                              na.rm = TRUE))
  grid <- sort(unique(grid))

  state <- init_sequential_state(grid, conditions = conds, task_type = task_type)
  state <- update_sequential_state(state, data)

  draws <- sample_capacity_posterior(state, n_samples, which = which)
  stat <- capacity_statistic(draws, delta = delta)

  list(
    curve = summarize_sequential_posterior(state, n_samples, which = which),
    curves = capacity_curves(state,
                             joint = if (which == "absence") "NN" else "AB"),
    stat = stat,
    verdict = capacity_verdict(stat, tau = tau),
    n_trials = state$n_trials,
    task_type = task_type,
    delta = delta,
    tau = tau
  )
}

#' @export
print.capacity_fit <- function(x, ...) print(unclass(x))

#' How many more trials the question needs
#'
#' Reports the verdict alongside upstream's documented trial requirements
#' (R/utils_sequential.R:152-161): a directional call confirms in roughly 30
#' trials per condition for a moderate effect, equivalence to UCIP in 150-300.
#' Printing the requirement next to an abstention is what turns "no answer" into
#' an informative one.
capacity_shortfall <- function(fit) {
  n <- min(fit$n_trials)
  need <- c(direction = 30L, equivalence = 150L)
  structure(
    list(
      verdict = fit$verdict,
      n_per_condition = n,
      needed_for_direction = need[["direction"]],
      needed_for_equivalence = need[["equivalence"]],
      short_by_direction = max(0L, need[["direction"]] - n),
      short_by_equivalence = max(0L, need[["equivalence"]] - n)
    ),
    class = "capacity_shortfall"
  )
}

#' @export
print.capacity_shortfall <- function(x, ...) {
  # Printed as two aligned lines rather than as a data frame: the frame is six
  # wide columns and overflows the panel, which reads as truncation rather than
  # as a result.
  mark <- function(short) if (short > 0L) sprintf("short by %d", short) else "met"
  cat(sprintf("what %d trials/condition buys\n", x$n_per_condition))
  cat(sprintf("  direction    needs %3d  %s\n",
              x$needed_for_direction, mark(x$short_by_direction)))
  cat(sprintf("  equivalence  needs %3d  %s\n",
              x$needed_for_equivalence, mark(x$short_by_equivalence)))
  invisible(x)
}
