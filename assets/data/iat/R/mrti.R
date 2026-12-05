# Mean response time invariance (mRTi) -- the selective-attention test.
#
# This replaces blocked Garner filtering, which is what independent_IAT actually
# did (manuscript/main_markup_2026-10-22.tex:200-207): rather than adding baseline
# and filtering blocks, it asks whether the RT distribution for a fixed target on
# one dimension is invariant across levels of the IRRELEVANT dimension, using
# trials already collected in the double-stimulus single-target conditions.
#
# That costs no extra trials. The paper also notes why the test is conservative:
# "because participants were never explicitly instructed to ignore the irrelevant
# stimulus", a failure to reject is weaker evidence of selective attention than a
# true filtering manipulation would give.
#
# Base R only: ks.test and t.test are in stats.

#' Test mean RT invariance across levels of an irrelevant dimension
#'
#' @param data Data frame of correct single-target double-stimulus trials with
#'   columns `rt` (seconds), `target` (the attended dimension's level, held fixed
#'   within a comparison) and `irrelevant` (the unattended dimension's level).
#' @param min_per_cell Minimum trials in each cell before a comparison is
#'   attempted. Below this the test is not run and the row reports NA rather than
#'   a p-value computed from a handful of trials.
#' @return One row per target level: the KS statistic and p-value, the mean RT
#'   difference, and whether the cell had enough data to ask.
#'
#' The KS test is distribution-free, which matters here: a mean-only test can miss
#' a crossover where the distributions differ in spread but not location, and that
#' is a real pattern in selective-attention data.
mrti_test <- function(data, min_per_cell = 8) {
  stopifnot(all(c("rt", "target", "irrelevant") %in% names(data)))
  targets <- sort(unique(data$target))

  rows <- lapply(targets, function(tg) {
    d <- data[data$target == tg, , drop = FALSE]
    levs <- sort(unique(d$irrelevant))
    base <- data.frame(target = tg, n_levels = length(levs),
                       n_min = NA_integer_, ks_d = NA_real_, p_value = NA_real_,
                       mean_diff = NA_real_, tested = FALSE,
                       stringsAsFactors = FALSE)
    if (length(levs) != 2L) return(base)

    a <- d$rt[d$irrelevant == levs[1]]
    b <- d$rt[d$irrelevant == levs[2]]
    base$n_min <- min(length(a), length(b))
    base$mean_diff <- mean(b) - mean(a)
    if (base$n_min < min_per_cell) return(base)

    # exact = FALSE: with ties (rounded RTs) the exact p-value is not defined and
    # R warns; the asymptotic value is what the paper's test used anyway.
    k <- suppressWarnings(stats::ks.test(a, b, exact = FALSE))
    base$ks_d <- as.numeric(k$statistic)
    base$p_value <- as.numeric(k$p.value)
    base$tested <- TRUE
    base
  })

  out <- do.call(rbind, rows)
  attr(out, "min_per_cell") <- min_per_cell
  class(out) <- c("mrti_result", "data.frame")
  out
}

#' Summarise mRTi across target levels
#'
#' Reports the number of target levels where invariance was rejected, and -- the
#' part that matters at this sample size -- how many could not be tested at all.
#' A test that was never run is not a pass.
mrti_summary <- function(res, alpha = 0.05) {
  tested <- res[res$tested, , drop = FALSE]
  list(
    n_levels = nrow(res),
    n_tested = nrow(tested),
    n_untestable = sum(!res$tested),
    n_rejected = sum(tested$p_value < alpha, na.rm = TRUE),
    min_cell_n = suppressWarnings(min(res$n_min, na.rm = TRUE)),
    alpha = alpha,
    # Power to detect a moderate distributional shift with a two-sample KS test
    # at n per cell in the teens is poor. Saying so is the honest reading of a
    # table of non-significant p-values.
    verdict = if (nrow(tested) == 0L) "untestable"
              else if (sum(tested$p_value < alpha, na.rm = TRUE) > 0L) "invariance rejected"
              else "no evidence against invariance (underpowered)"
  )
}

#' @export
print.mrti_result <- function(x, ...) {
  s <- mrti_summary(x)
  cat(sprintf("mRTi -- %d target levels, %d testable (min %d per cell)\n",
              s$n_levels, s$n_tested, s$min_cell_n))
  print(as.data.frame(x), digits = 3, row.names = FALSE)
  cat(sprintf("\n%s\n", s$verdict))
  invisible(x)
}
