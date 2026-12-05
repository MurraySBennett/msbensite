# The IAT D-score -- the panel the other two are measured against.
#
# Greenwald, Nosek & Banaji (2003), the improved scoring algorithm D1: drop
# latencies above 10 s, drop a participant with more than 10% of trials under
# 300 ms, replace error latencies with the block mean plus a 600 ms penalty, then
# take the difference of block means divided by the pooled SD of all included
# correct latencies.
#
# It is here as the foil, not as a recommendation. The point of printing it beside
# the GRT and capacity panels is that this procedure returns a single number with
# a verbal label attached at ANY sample size, including one where the other two
# analyses decline to answer. Nothing in the D-score reports how much data it had.
#
# Base R only.

#' Conventional bootstrap interval for the D-score
#'
#' The D-score as published has no interval. This computes one so the panel can
#' show what the single number conceals; it is not part of the standard scoring
#' algorithm and is labelled as an addition wherever it is displayed.
.d_boot <- function(compat, incompat, n_boot, level) {
  if (n_boot <= 0L) return(c(NA_real_, NA_real_))
  d <- replicate(n_boot, {
    a <- sample(compat, length(compat), replace = TRUE)
    b <- sample(incompat, length(incompat), replace = TRUE)
    s <- stats::sd(c(a, b))
    if (!is.finite(s) || s == 0) NA_real_ else (mean(b) - mean(a)) / s
  })
  a <- (1 - level) / 2
  as.numeric(stats::quantile(d, c(a, 1 - a), na.rm = TRUE))
}

#' Score an IAT block pair
#'
#' @param data Data frame with `rt` in seconds, `block` in "compatible" /
#'   "incompatible", and logical `correct`.
#' @param penalty Error penalty in seconds (600 ms in D1).
#' @param n_boot Bootstrap replicates for the interval; 0 to skip.
#' @return A list with the D-score, the verbal label the published algorithm
#'   licenses, the bootstrap interval, and the exclusion counts.
iat_dscore <- function(data, penalty = 0.6, upper_cut = 10, lower_cut = 0.3,
                       n_boot = 2000, level = 0.95) {
  stopifnot(all(c("rt", "block", "correct") %in% names(data)))
  n_raw <- nrow(data)

  d <- data[is.finite(data$rt) & data$rt <= upper_cut, , drop = FALSE]
  n_fast <- sum(d$rt < lower_cut)
  too_fast_flag <- n_fast / max(1L, nrow(d)) > 0.10

  # Error latencies are replaced by their own block's mean of correct trials
  # plus the penalty, per D1.
  for (b in unique(d$block)) {
    in_b <- d$block == b
    ok <- in_b & d$correct
    if (!any(ok)) next
    d$rt[in_b & !d$correct] <- mean(d$rt[ok]) + penalty
  }

  compat <- d$rt[d$block == "compatible"]
  incompat <- d$rt[d$block == "incompatible"]
  pooled_sd <- stats::sd(c(compat, incompat))

  dscore <- if (length(compat) < 2L || length(incompat) < 2L ||
                !is.finite(pooled_sd) || pooled_sd == 0) NA_real_
            else (mean(incompat) - mean(compat)) / pooled_sd

  ci <- .d_boot(compat, incompat, n_boot, level)

  # The conventional Cohen-style bands the published algorithm invites. Printed
  # verbatim because the demo's argument is about what this label claims, and
  # softening it here would hide the thing being criticised.
  label <- if (is.na(dscore)) "not computable"
           else if (abs(dscore) < 0.15) "little to no automatic preference"
           else if (abs(dscore) < 0.35) "slight automatic preference"
           else if (abs(dscore) < 0.65) "moderate automatic preference"
           else "strong automatic preference"

  list(
    d = dscore,
    label = label,
    ci_lower = ci[1], ci_upper = ci[2], level = level,
    n_compatible = length(compat),
    n_incompatible = length(incompat),
    n_dropped_slow = n_raw - nrow(d),
    n_fast = n_fast,
    too_fast_flag = too_fast_flag,
    # The interval the published procedure reports: there isn't one.
    reported_uncertainty = "none"
  )
}

#' @export
print.iat_dscore <- function(x, ...) {
  cat(sprintf("IAT D = %+.2f -- \"%s\"\n", x$d, x$label))
  cat(sprintf("  as published: no interval is reported\n"))
  cat(sprintf("  bootstrap %d%% interval (added here): [%+.2f, %+.2f]\n",
              round(100 * x$level), x$ci_lower, x$ci_upper))
  cat(sprintf("  n = %d compatible, %d incompatible\n",
              x$n_compatible, x$n_incompatible))
  if (x$too_fast_flag)
    cat("  flag: more than 10% of trials under 300 ms\n")
  invisible(x)
}
