# GRIN's counts-only posterior, as a base-R forward pass.
#
# Why this exists. GRIN ships two backends and neither runs in the browser as R:
# the R package needs native libtorch, and libtorch has no WebAssembly build; the
# browser path is onnxruntime-web, which is JavaScript. This file is the third
# backend -- the same trained weights, evaluated with `%*%`, `tanh` and `pnorm`,
# so the GRT fit runs inside webR alongside the capacity and mRTi code.
#
# It is a transcription of the exported graph, not a reimplementation of the
# model. Every step below corresponds to a node in
# grin/web/assets/models/cm/npe_model.v1.0.0.onnx, dumped on 2026-12-02, and
# `tests/test_grin_r.R` holds it to onnxruntime's own outputs on 200 matrices
# spanning 1-912 trials per stimulus.
#
# Dependencies: jsonlite, to read the weight file. Nothing else -- no compiled
# code, no torch, no Suggests that matter at runtime.

# ---------------------------------------------------------------- weights

#' Load the exported GRIN weights
#'
#' @param path JSON written by tools/export_weights.py.
#' @return A list with `tensors` as R matrices (row-major reshaped to match the
#'   ONNX dims), plus the parameter names and graph constants.
grin_load_weights <- function(path) {
  raw <- jsonlite::fromJSON(path, simplifyVector = TRUE)

  # ONNX stores Gemm weights as (out, in) and the JSON carries them row-major.
  # R's array() fills column-major, so fill as (in, out) and transpose -- that
  # lands the (out, in) matrix the graph expects without a byrow= copy.
  tensors <- lapply(raw$tensors, function(t) {
    d <- as.integer(t$dim)
    if (length(d) == 1L) return(as.numeric(t$data))
    t(array(as.numeric(t$data), dim = rev(d)))
  })

  structure(
    list(
      version = raw$version,
      artifact_sha256 = raw$artifact_sha256,
      param_names = as.character(raw$param_names),
      stimulus_order = as.character(raw$stimulus_order),
      trained_trial_range = as.integer(raw$trained_trial_range),
      constants = raw$constants,
      tensors = tensors
    ),
    class = "grin_weights"
  )
}

#' @export
print.grin_weights <- function(x, ...) {
  cat("GRIN counts-only weights, base-R backend\n")
  cat("  version            ", x$version, "\n")
  cat("  trained trial range", paste(x$trained_trial_range, collapse = "-"),
      "per stimulus\n")
  cat("  parameters         ", length(x$param_names), "\n")
  invisible(x)
}

# ---------------------------------------------------------------- activations

# Exact GELU. The graph spells it x * 0.5 * (1 + erf(x / sqrt(2))), which is
# x * pnorm(x); using pnorm avoids needing an erf and is accurate in the tails
# where a tanh approximation is not.
.gelu <- function(x) x * pnorm(x)

# Softplus, computed in the numerically stable branch so a large pre-activation
# cannot overflow exp() and return Inf where the graph returns x.
.softplus <- function(x) ifelse(x > 20, x, log1p(exp(pmin(x, 20))))

.softmax_rows <- function(x) {
  m <- apply(x, 1L, max)
  e <- exp(x - m)
  e / rowSums(e)
}

# Gemm(input, W, b) with W stored (out, in): input %*% t(W) + b.
.gemm <- function(h, W, b) sweep(h %*% t(W), 2L, b, `+`)

# ---------------------------------------------------------------- forward pass

#' GRIN posterior from confusion counts
#'
#' @param counts Numeric matrix, one row per participant, 16 columns: the 4x4
#'   confusion matrix flattened row-major, rows = stimuli, columns = responses,
#'   both in canonical order A1B1, A1B2, A2B1, A2B2. A bare length-16 vector is
#'   treated as one participant.
#' @param trials Numeric matrix of per-stimulus trial totals, 4 columns (the row
#'   sums of each confusion matrix). A bare length-4 vector is one participant.
#' @param w Weights from [grin_load_weights()].
#' @return A list of matrices: `mean` and `std` (12 columns, named by
#'   `w$param_names`), `p_corr` (3 columns: PI, RHO1, free) and `p_sep`
#'   (2 columns: P(separability of A), P(separability of B)).
#'
#' Counts are converted to proportions inside the network, and the trial totals
#' enter separately on a log10 scale -- that second input is how the posterior
#' knows how little data it has, and why proportions alone are refused.
grin_forward <- function(counts, trials, w) {
  if (is.null(dim(counts))) counts <- matrix(counts, nrow = 1L)
  if (is.null(dim(trials))) trials <- matrix(trials, nrow = 1L)
  stopifnot(ncol(counts) == 16L, ncol(trials) == 4L,
            nrow(counts) == nrow(trials))

  k <- w$constants
  tn <- w$tensors
  n_z <- as.integer(k$n_z)          # 8 sensitivity parameters
  n_p <- as.integer(k$n_params)     # 12 total; the last 4 are correlations

  # Featurise: 16 row-wise proportions, then log10 of the four trial totals.
  tr <- pmax(trials, k$trials_min)
  props <- counts / tr[, rep(seq_len(4L), each = 4L), drop = FALSE]
  x <- cbind(props, log(tr) / k$log_base)

  # Encoder: three tanh layers of width 128.
  h <- tanh(.gemm(x, tn[["m.encoder.0.weight"]], tn[["m.encoder.0.bias"]]))
  h <- tanh(.gemm(h, tn[["m.encoder.3.weight"]], tn[["m.encoder.3.bias"]]))
  h <- tanh(.gemm(h, tn[["m.encoder.6.weight"]], tn[["m.encoder.6.bias"]]))

  # Gaussian head. `mean_raw` is unconstrained; the four correlation parameters
  # are then squashed through tanh into (-1, 1).
  mean_raw <- .gemm(h, tn[["m.head.mean.weight"]], tn[["m.head.mean.bias"]])
  rho_raw <- mean_raw[, (n_z + 1L):n_p, drop = FALSE]
  rho <- tanh(rho_raw)
  post_mean <- cbind(mean_raw[, 1:n_z, drop = FALSE], rho)

  # Marginal SD comes from a full covariance factor, not the diagonal alone:
  # var_j = (softplus(diag_j) + eps)^2 + sum of squared lower-triangular entries
  # in row j, which `rowmap` (66 x 12) accumulates.
  diag_sd <- .softplus(.gemm(h, tn[["m.head.diag.weight"]],
                             tn[["m.head.diag.bias"]])) + k$diag_eps
  lower <- .gemm(h, tn[["m.head.lower.weight"]], tn[["m.head.lower.bias"]])
  var_total <- diag_sd^2 + (lower^2) %*% tn[["rowmap"]]
  sd_raw <- sqrt(pmax(var_total, k$var_floor))

  # Delta method through the tanh, so the reported SD is on the same scale as
  # the reported correlation: d tanh(u)/du = 1 - tanh(u)^2.
  post_sd <- cbind(
    sd_raw[, 1:n_z, drop = FALSE],
    (1 - rho^2) * sd_raw[, (n_z + 1L):n_p, drop = FALSE]
  )

  colnames(post_mean) <- colnames(post_sd) <- w$param_names

  .class_head <- function(prefix) {
    g <- .gelu(.gemm(h, tn[[paste0("m.", prefix, ".0.weight")]],
                     tn[[paste0("m.", prefix, ".0.bias")]]))
    .softmax_rows(.gemm(g, tn[[paste0("m.", prefix, ".2.weight")]],
                        tn[[paste0("m.", prefix, ".2.bias")]]))
  }

  p_corr <- .class_head("corr_head")
  colnames(p_corr) <- c("pi", "rho1", "free")

  # Each separability head is a 2-way softmax; the graph returns column 2, the
  # probability that the dimension IS separable.
  p_sep <- cbind(.class_head("sepA_head")[, 2L], .class_head("sepB_head")[, 2L])
  colnames(p_sep) <- c("A", "B")

  list(mean = post_mean, std = post_sd, p_corr = p_corr, p_sep = p_sep)
}

# ---------------------------------------------------------------- user surface

#' Fit GRIN to one participant's identification data
#'
#' @param counts Length-16 flattened confusion matrix, or a 4x4 matrix.
#' @param trials Length-4 per-stimulus totals; defaults to the row sums.
#' @param w Weights from [grin_load_weights()].
#' @param level Credible level for the reported interval.
#' @return A data frame, one row per parameter: posterior mean, SD and interval,
#'   plus the construct probabilities as attributes.
#'
#' The interval is a Gaussian approximation, mean +/- z * sd, matching what the
#' GRIN R package and the browser app report. At the trial counts this
#' walkthrough collects it is wide, and that width is the finding.
grin_fit <- function(counts, trials = NULL, w, level = 0.90) {
  if (is.matrix(counts) && all(dim(counts) == c(4L, 4L))) {
    cm <- counts
    counts <- as.numeric(t(cm))  # row-major flatten: rows = stimuli
  } else {
    cm <- matrix(as.numeric(counts), 4L, 4L, byrow = TRUE)
  }
  if (is.null(trials)) trials <- rowSums(cm)

  out <- grin_forward(counts, trials, w)
  z <- qnorm(1 - (1 - level) / 2)

  res <- data.frame(
    parameter = w$param_names,
    mean = as.numeric(out$mean),
    sd = as.numeric(out$std),
    lower = as.numeric(out$mean) - z * as.numeric(out$std),
    upper = as.numeric(out$mean) + z * as.numeric(out$std),
    row.names = NULL,
    stringsAsFactors = FALSE
  )
  # Correlations are bounded; an unclipped Gaussian interval would print a
  # correlation above 1 at low n, which reads as a bug rather than as width.
  is_rho <- grepl("^rho_", res$parameter)
  res$lower[is_rho] <- pmax(res$lower[is_rho], -1)
  res$upper[is_rho] <- pmin(res$upper[is_rho], 1)

  attr(res, "p_corr") <- drop(out$p_corr)
  attr(res, "p_sep") <- drop(out$p_sep)
  attr(res, "trials") <- trials
  attr(res, "level") <- level
  class(res) <- c("grin_fit", "data.frame")
  res
}

#' @export
print.grin_fit <- function(x, ...) {
  pc <- attr(x, "p_corr"); ps <- attr(x, "p_sep")
  tr <- attr(x, "trials")
  cat(sprintf("GRIN fit -- %d trials (%s per stimulus)\n", sum(tr),
              paste(tr, collapse = "/")))
  cat(sprintf("  P(perceptual independence)  %.2f\n", pc[["pi"]]))
  cat(sprintf("  P(separable | A, B)         %.2f, %.2f\n", ps[["A"]], ps[["B"]]))
  cat(sprintf("  %d%% intervals below\n\n", round(100 * attr(x, "level"))))
  print(as.data.frame(x), digits = 3, row.names = FALSE)
  if (min(tr) < 20) {
    # Wrapped short enough to fit a dashboard panel without horizontal scroll.
    cat(sprintf("\nNote: %d trials for the sparsest stimulus.\n", min(tr)))
    cat("GRIN is calibrated here, but the posterior\n")
    cat("is wide and should be read as such.\n")
  }
  invisible(x)
}
