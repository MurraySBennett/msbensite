# ---------------------------------------------------------------------------
# offer-experiment.R
#
# The code behind the decision-experiment walkthrough at
# https://murraysbennett.com/decision-experiments.html
#
# Everything on that page is computed in the browser. This script is the same
# maths in R, so that anyone who wants to check a number, change an assumption
# or lift a piece of it into their own work can do that without reading
# JavaScript. Parts 1 to 5 use base R only and need nothing installed. Part 6 is
# the proper Bayesian hierarchical fit and needs brms, which is the model the
# page's fast version is standing in for.
#
# All data here is simulated. There is no client, no real organisation and no
# real response rate anywhere in this file.
#
# Murray S. Bennett, December 2026.
# ---------------------------------------------------------------------------

set.seed(20261215)


# ---------------------------------------------------------------------------
# Part 0: the scenario
#
# The page offers three interchangeable scenarios. They differ only in what a
# message costs to send, what a response is worth, and how many people are
# eligible. Nothing below cares which one is loaded, which is the point.
# ---------------------------------------------------------------------------

scenarios <- list(
  # The survey is the odd one out and is the page's default. Its cost is not
  # money paid out per respondent but responses lost to a longer question, so
  # break-even is where the gain in usable reports cancels the respondents the
  # extra length drives away. The arithmetic below does not change at all.
  survey = list(
    label = "A national health surveillance survey, reworded symptom question",
    cost_per_message = 0.11,   # the 0.6% who abandon, priced at a response
    value_per_response = 18,   # the analytic value of one usable weekly report
    eligible = 140000,
    baseline = 0.74
  ),
  rebate = list(
    label = "State Revenue Office, letter about an unclaimed rebate",
    cost_per_message = 1.10,   # postage, printing and handling
    value_per_response = 580,  # the rebate that reaches the household
    eligible = 95000,
    baseline = 0.062           # the rate at which people claim with no letter
  ),
  savings = list(
    label = "Harbour Mutual Bank, prompt that idle savings could earn more",
    cost_per_message = 1.80,
    value_per_response = 145,
    eligible = 240000,
    baseline = 0.041
  ),
  renewal = list(
    label = "Tasman General Insurance, renewal reminder with cheaper cover",
    cost_per_message = 2.40,
    value_per_response = 310,
    eligible = 180000,
    baseline = 0.118
  ),
  # Eleven farms rather than one very large one, because a single commercial
  # flock of about 2,800 ewes detects an uplift the size of its own break-even
  # roughly half the time. See part 7.
  livestock = list(
    label = "A producer group of eleven sheep farms, supplement at joining",
    cost_per_message = 2.40,
    value_per_response = 95,
    eligible = 31000,
    baseline = 0.86
  )
)

# The uplift the message has to buy before it pays for itself.
# Plain reading: divide what it costs to send by what a response is worth.
break_even_uplift <- function(cost_per_message, value_per_response) {
  if (value_per_response <= 0) return(Inf)
  cost_per_message / value_per_response
}


# ---------------------------------------------------------------------------
# Part 1: one simulated experiment
#
# Split the sample at random, send the message to one group, and count who
# acted. Randomising is what makes the difference between the groups an
# estimate of the message's effect rather than an estimate of who was already
# going to act.
# ---------------------------------------------------------------------------

allocate <- function(total, holdout_fraction) {
  control <- max(1, min(total - 1, round(total * holdout_fraction)))
  list(control = control, treated = total - control)
}

simulate_experiment <- function(baseline, uplift, control, treated) {
  list(
    control = control,
    treated = treated,
    control_hits = rbinom(1, control, baseline),
    treated_hits = rbinom(1, treated, min(1, max(0, baseline + uplift)))
  )
}

# The two-sided p-value from a pooled-variance two-proportion test.
p_value_for <- function(control_hits, control, treated_hits, treated) {
  if (control <= 0 || treated <= 0) return(1)
  pooled <- (control_hits + treated_hits) / (control + treated)
  se <- sqrt(pooled * (1 - pooled) * (1 / control + 1 / treated))
  if (se == 0) return(1)
  z <- (treated_hits / treated - control_hits / control) / se
  2 * (1 - pnorm(abs(z)))
}

# The one-sided p-value for the treated arm beating the control arm. This is the
# test part 4 checks repeatedly, and it is one-sided because the decision is:
# nobody rolls an offer out on the strength of it having done significantly
# worse than nothing. Testing two-sided at 5% and also requiring the treated arm
# to be ahead would be a one-sided test at 2.5%, which comes in at 2.7% on a
# single look and so could not be read against the 5% the test advertises.
one_sided_p <- function(control_hits, control, treated_hits, treated) {
  if (control <= 0 || treated <= 0) return(1)
  two_sided <- p_value_for(control_hits, control, treated_hits, treated)
  if (treated_hits / treated > control_hits / control) two_sided / 2
  else 1 - two_sided / 2
}


# ---------------------------------------------------------------------------
# Part 2: how often the design would find the effect
#
# power = Phi((|tau| - z * se_null) / se_alt)
#
# Plain reading: how far the true uplift sits past the wobble you would expect
# from splitting people at random, measured in units of that wobble.
# ---------------------------------------------------------------------------

power_closed_form <- function(baseline, uplift, control, treated, alpha = 0.05) {
  p0 <- baseline
  p1 <- min(0.999999, max(0.000001, baseline + uplift))
  total <- control + treated
  pooled <- (control * p0 + treated * p1) / total
  se_null <- sqrt(pooled * (1 - pooled) * (1 / control + 1 / treated))
  se_alt <- sqrt(p0 * (1 - p0) / control + p1 * (1 - p1) / treated)
  if (se_alt == 0) return(if (uplift == 0) alpha else 1)
  critical <- qnorm(1 - alpha / 2)
  pnorm((abs(uplift) - critical * se_null) / se_alt) +
    pnorm((-abs(uplift) - critical * se_null) / se_alt)
}

power_by_simulation <- function(baseline, uplift, control, treated,
                                runs = 4000, alpha = 0.05) {
  hits <- replicate(runs, {
    trial <- simulate_experiment(baseline, uplift, control, treated)
    p_value_for(trial$control_hits, trial$control,
                trial$treated_hits, trial$treated) < alpha
  })
  mean(hits)
}

# What the holdout costs, at a given truth. Everybody held back is somebody who
# would have acted at the treated rate and instead acted at the baseline one.
holdout_cost <- function(control, uplift, cost_per_message, value_per_response) {
  max(0, control * (uplift * value_per_response - cost_per_message))
}

power_by_holdout <- function(scenario, uplift, total,
                             fractions = seq(0.02, 0.5, by = 0.02)) {
  do.call(rbind, lapply(fractions, function(f) {
    arms <- allocate(total, f)
    data.frame(
      holdout = f,
      control = arms$control,
      treated = arms$treated,
      power = power_closed_form(scenario$baseline, uplift, arms$control, arms$treated),
      holdout_cost = holdout_cost(arms$control, uplift,
                                  scenario$cost_per_message,
                                  scenario$value_per_response)
    )
  }))
}


# ---------------------------------------------------------------------------
# Part 3: the posterior for the uplift
#
# Both arms are conjugate. With a Beta(1, 1) prior, an arm that saw s responses
# from n people has posterior Beta(1 + s, 1 + n - s).
#
# Plain reading: start from knowing nothing, then add the responses and the
# non-responses you actually saw.
#
# The uplift is the difference of two independent Betas, so its density is their
# convolution. That integral is done numerically on cells sized from the
# posteriors' own spread, which is exactly what the page does, so the numbers
# here and the numbers on the page agree rather than merely resemble each other.
# ---------------------------------------------------------------------------

arm_posterior <- function(hits, n, prior = c(1, 1)) {
  c(a = prior[1] + hits, b = prior[2] + max(0, n - hits))
}

beta_moments <- function(post) {
  total <- post[["a"]] + post[["b"]]
  c(mean = unname(post[["a"]] / total),
    sd = unname(sqrt(post[["a"]] * post[["b"]] / (total^2 * (total + 1)))))
}

rate_cells <- function(post, step) {
  moments <- beta_moments(post)
  low <- max(step / 2, moments[["mean"]] - 8 * moments[["sd"]])
  high <- min(1 - step / 2, moments[["mean"]] + 8 * moments[["sd"]])
  count <- max(3, round((high - low) / step) + 1)
  x <- low + (seq_len(count) - 1) * step
  values <- dbeta(x, post[["a"]], post[["b"]])
  values[!is.finite(values)] <- 0
  list(start = low, values = values / sum(values))
}

uplift_posterior <- function(control_hits, control, treated_hits, treated,
                             prior = c(1, 1)) {
  control_arm <- arm_posterior(control_hits, control, prior)
  treated_arm <- arm_posterior(treated_hits, treated, prior)
  spreads <- c(beta_moments(control_arm)[["sd"]], beta_moments(treated_arm)[["sd"]])
  narrow <- min(spreads)
  wide <- max(spreads)
  step <- min(narrow / 1.5, max(narrow / 30, wide / 180))

  low <- rate_cells(control_arm, step)
  high <- rate_cells(treated_arm, step)

  # The difference of the two grids, by fast Fourier transform.
  #
  # Note the argument order and the absence of a rev(). R's type = "open"
  # already reverses its second argument, so convolve(high, low, "open") is the
  # sum over treated minus control that this needs. Passing rev(low) reverses it
  # twice and quietly gives the distribution of the wrong difference, which for
  # two posteriors of similar shape looks almost right and is not.
  mass <- convolve(high$values, low$values, type = "open")
  mass[mass < 0] <- 0
  mass <- mass / sum(mass)

  base <- high$start - low$start - (length(low$values) - 1) * step
  list(grid = base + (seq_along(mass) - 1) * step, mass = mass, step = step)
}

# The chance the uplift clears a threshold. A threshold landing inside a cell
# takes its share of that cell, which is what keeps two identical arms at an
# even chance of beating each other instead of a 47% one.
prob_above <- function(post, threshold) {
  left <- post$grid - post$step / 2
  right <- post$grid + post$step / 2
  share <- pmin(1, pmax(0, (right - threshold) / post$step))
  sum(post$mass * share)
}

posterior_mean <- function(post) sum(post$grid * post$mass)

credible_interval <- function(post, width = 0.95) {
  tail <- (1 - width) / 2
  at <- function(target) {
    cumulative <- cumsum(post$mass)
    k <- which(cumulative >= target)[1]
    if (is.na(k)) return(max(post$grid) + post$step / 2)
    before <- if (k == 1) 0 else cumulative[k - 1]
    within <- if (post$mass[k] > 0) (target - before) / post$mass[k] else 0.5
    post$grid[k] - post$step / 2 + within * post$step
  }
  c(low = at(tail), high = at(1 - tail))
}

# What each choice stands to lose.
#
#   loss(roll out) = V * E[max(0, t* - delta)]
#   loss(hold)     = V * E[max(0, delta - t*)]
#
# Plain reading: if you send it to everybody and the uplift turns out not to
# cover the postage, this is how far short it falls, averaged over everything
# the data still allows. Holding is the mirror image.
expected_loss <- function(post, break_even, value_per_response, population) {
  left <- post$grid - post$step / 2
  right <- post$grid + post$step / 2
  below <- pmin(post$step, pmax(0, break_even - left))
  above <- pmin(post$step, pmax(0, right - break_even))
  rollout <- sum(post$mass * (below / post$step) *
                   ifelse(right <= break_even, break_even - post$grid, below / 2))
  hold <- sum(post$mass * (above / post$step) *
                ifelse(left >= break_even, post$grid - break_even, above / 2))
  list(
    rollout_rate = rollout,
    hold_rate = hold,
    rollout_dollars = rollout * value_per_response * population,
    hold_dollars = hold * value_per_response * population
  )
}


# ---------------------------------------------------------------------------
# Part 4: when to stop
#
# Two rules, and what repeated testing does to each. A fixed sample tested once
# keeps the false-positive rate it advertises. The same test applied at every
# interim look does not, because every look is another chance to cross the line.
# ---------------------------------------------------------------------------

peeking_false_positives <- function(baseline, total, looks, runs = 2000,
                                    alpha = 0.05, holdout = 0.5) {
  arms <- allocate(total, holdout)
  per_look_control <- arms$control / looks
  per_look_treated <- arms$treated / looks
  crossed <- replicate(runs, {
    control_hits <- 0
    treated_hits <- 0
    ever <- FALSE
    for (look in seq_len(looks)) {
      control_so_far <- round(per_look_control * look)
      treated_so_far <- round(per_look_treated * look)
      control_hits <- control_hits +
        rbinom(1, control_so_far - round(per_look_control * (look - 1)), baseline)
      treated_hits <- treated_hits +
        rbinom(1, treated_so_far - round(per_look_treated * (look - 1)), baseline)
      if (one_sided_p(control_hits, control_so_far,
                      treated_hits, treated_so_far) < alpha) ever <- TRUE
    }
    ever
  })
  mean(crossed)
}

# The loss rule's own error rate under the same null, because it is not free
# either and a page that only showed the p-value version would be selling
# something.
loss_rule_false_positives <- function(scenario, total, looks,
                                      threshold_dollars = 10000,
                                      runs = 2000, holdout = 0.5) {
  arms <- allocate(total, holdout)
  break_even <- break_even_uplift(scenario$cost_per_message, scenario$value_per_response)
  wrong <- replicate(runs, {
    control_hits <- 0
    treated_hits <- 0
    decided_rollout <- FALSE
    for (look in seq_len(looks)) {
      control_so_far <- round(arms$control / looks * look)
      treated_so_far <- round(arms$treated / looks * look)
      control_hits <- control_hits + rbinom(
        1, control_so_far - round(arms$control / looks * (look - 1)), scenario$baseline)
      treated_hits <- treated_hits + rbinom(
        1, treated_so_far - round(arms$treated / looks * (look - 1)), scenario$baseline)
      post <- uplift_posterior(control_hits, control_so_far, treated_hits, treated_so_far)
      loss <- expected_loss(post, break_even, scenario$value_per_response, scenario$eligible)
      if (loss$rollout_dollars < threshold_dollars) {
        decided_rollout <- TRUE
        break
      }
    }
    decided_rollout
  })
  mean(wrong)
}


# ---------------------------------------------------------------------------
# Part 5: different responses for different groups
#
# A normal-normal hierarchical model over segment uplifts, fitted by maximum
# marginal likelihood.
#
#   d_j ~ Normal(mu, tau^2 + s_j^2)
#
# Plain reading: segments are allowed to differ, but a segment with little data
# is told to look like the others until it has earned the right not to.
#
# This is the fast version. Part 6 is the one that integrates over mu and tau
# instead of fixing them at their most likely values.
# ---------------------------------------------------------------------------

hierarchical_fit <- function(estimates, standard_errors) {
  log_marginal <- function(tau_squared) {
    w <- 1 / (tau_squared + standard_errors^2)
    mu <- sum(w * estimates) / sum(w)
    variance <- tau_squared + standard_errors^2
    list(value = sum(dnorm(estimates, mu, sqrt(variance), log = TRUE)), mu = mu)
  }
  spread <- max(standard_errors) * 8 + 0.02
  pick <- function(candidates) {
    scored <- lapply(candidates, log_marginal)
    best <- which.max(vapply(scored, function(s) s$value, numeric(1)))
    list(tau_squared = candidates[best], mu = scored[[best]]$mu,
         value = scored[[best]]$value)
  }
  coarse <- pick(c(0, (seq_len(400) / 400)^2 * spread^2))
  # Refine inside the winning cell, because the grid alone leaves tau off by
  # enough to move the shrunk estimates in their fourth decimal place.
  gap <- spread^2 / 400
  fine <- pick(seq(max(0, coarse$tau_squared - gap), coarse$tau_squared + gap,
                   length.out = 61))
  best <- if (fine$value > coarse$value) fine else coarse
  tau_squared <- best$tau_squared
  mu <- best$mu

  precision_data <- 1 / standard_errors^2
  if (tau_squared > 0) {
    precision_prior <- 1 / tau_squared
    pooled <- (estimates * precision_data + mu * precision_prior) /
      (precision_data + precision_prior)
    pooled_se <- sqrt(1 / (precision_data + precision_prior))
  } else {
    pooled <- rep(mu, length(estimates))
    pooled_se <- rep(sqrt(1 / sum(precision_data)), length(estimates))
  }
  list(mu = mu, tau = sqrt(tau_squared), pooled = pooled, pooled_se = pooled_se)
}

# How much a segment's own data counts towards its own answer, from none to all.
shrinkage_weight <- function(standard_error, tau) {
  if (tau <= 0) return(0)
  precision_data <- 1 / standard_error^2
  precision_data / (precision_data + 1 / tau^2)
}

simulate_segments <- function(scenario, segment_n, true_mean, true_spread,
                              segments = 6) {
  truth <- rnorm(segments, true_mean, true_spread)
  estimates <- numeric(segments)
  errors <- numeric(segments)
  for (j in seq_len(segments)) {
    control_hits <- rbinom(1, segment_n, scenario$baseline)
    treated_hits <- rbinom(1, segment_n,
                           min(0.99, max(0.001, scenario$baseline + truth[j])))
    pc <- control_hits / segment_n
    pt <- treated_hits / segment_n
    estimates[j] <- pt - pc
    errors[j] <- max(1e-4, sqrt(pc * (1 - pc) / segment_n + pt * (1 - pt) / segment_n))
  }
  list(truth = truth, estimates = estimates, errors = errors)
}

# The comparison section 5 makes: fit both ways, and see which lands closer to
# the truth it was generated from.
compare_pooling <- function(scenario, segment_n, true_spread, runs = 400) {
  wins <- replicate(runs, {
    sim <- simulate_segments(scenario, segment_n, 0.02, true_spread)
    fit <- hierarchical_fit(sim$estimates, sim$errors)
    alone <- sum((sim$estimates - sim$truth)^2)
    shared <- sum((fit$pooled - sim$truth)^2)
    shared < alone
  })
  mean(wins)
}


# ---------------------------------------------------------------------------
# Part 6b: what a small design can and cannot settle
#
# Power has no closed form in the uplift, because the uplift sits inside both
# standard errors as well as in the numerator, so this bisects on it.
#
# Plain reading: the smallest real effect you could expect to catch, rather
# than the smallest one you would like to catch.
# ---------------------------------------------------------------------------

minimum_detectable_effect <- function(baseline, control, treated,
                                      alpha = 0.05, target = 0.8) {
  ceiling <- min(0.95, 1 - baseline - 1e-9)
  if (ceiling <= 0) return(NA_real_)
  reaches <- function(u) power_closed_form(baseline, u, control, treated, alpha) >= target
  if (!reaches(ceiling)) return(NA_real_)
  low <- 0
  high <- ceiling
  for (i in seq_len(60)) {
    middle <- (low + high) / 2
    if (reaches(middle)) high <- middle else low <- middle
  }
  high
}

# Randomising whole groups rather than splitting inside them inflates the
# variance by 1 + (m - 1) rho. Plain reading: comparing whole groups wastes
# most of your animals, because you are really comparing a handful of groups.
cluster_design_effect <- function(cluster_size, rho) {
  if (cluster_size <= 1) return(1)
  1 + (cluster_size - 1) * max(0, rho)
}


# ---------------------------------------------------------------------------
# Part 6: the full Bayesian hierarchical model
#
# Optional, and the one that would actually be fitted in a piece of work. It
# differs from part 5 by integrating over the common mean and the spread rather
# than fixing them, which matters most when there are few segments, because that
# is exactly when the spread is least well known.
#
# install.packages("brms") first. Expect a few minutes to compile.
# ---------------------------------------------------------------------------

hierarchical_fit_stan <- function(segment_counts) {
  if (!requireNamespace("brms", quietly = TRUE)) {
    stop("part 6 needs brms: install.packages(\"brms\")")
  }
  # segment_counts: a data frame with columns segment, arm, hits, n
  # A logistic model with a varying intercept and a varying treatment effect by
  # segment is the hierarchical model written the way it should be written, on
  # the log-odds scale, with the partial pooling done by the prior on the
  # varying effects rather than by a plug-in estimate of their spread.
  brms::brm(
    hits | trials(n) ~ 1 + arm + (1 + arm | segment),
    data = segment_counts,
    family = brms::brmsfamily("binomial", link = "logit"),
    prior = c(
      brms::set_prior("normal(0, 1.5)", class = "Intercept"),
      brms::set_prior("normal(0, 0.5)", class = "b"),
      brms::set_prior("exponential(5)", class = "sd")
    ),
    chains = 4, iter = 3000, seed = 20261215,
    control = list(adapt_delta = 0.95)
  )
}


# ---------------------------------------------------------------------------
# Reproduce the page's headline numbers
# ---------------------------------------------------------------------------

main <- function(which = "rebate") {
  scenario <- scenarios[[which]]
  break_even <- break_even_uplift(scenario$cost_per_message, scenario$value_per_response)

  cat("Scenario:", scenario$label, "\n")
  cat(sprintf("Baseline response rate: %.1f%%\n", 100 * scenario$baseline))
  cat(sprintf("Break-even uplift: %.4f%% of people, which is $%.2f / $%.0f\n\n",
              100 * break_even, scenario$cost_per_message, scenario$value_per_response))

  cat("--- Part 2: power against holdout size, 20,000 people, 1 point uplift ---\n")
  print(power_by_holdout(scenario, uplift = 0.01, total = 20000,
                         fractions = c(0.05, 0.1, 0.2, 0.33, 0.5)), row.names = FALSE)
  arms <- allocate(20000, 0.3)
  cat(sprintf("\nClosed form at a 30%% holdout: %.4f\n",
              power_closed_form(scenario$baseline, 0.01, arms$control, arms$treated)))
  cat(sprintf("Simulated over 4,000 runs:    %.4f\n\n",
              power_by_simulation(scenario$baseline, 0.01, arms$control, arms$treated)))

  cat("--- Part 3: the posterior after one experiment ---\n")
  trial <- simulate_experiment(scenario$baseline, 0.01, arms$control, arms$treated)
  post <- uplift_posterior(trial$control_hits, trial$control,
                           trial$treated_hits, trial$treated)
  interval <- credible_interval(post)
  loss <- expected_loss(post, break_even, scenario$value_per_response, scenario$eligible)
  cat(sprintf("Control  %d of %d, treated %d of %d\n",
              trial$control_hits, trial$control, trial$treated_hits, trial$treated))
  cat(sprintf("Posterior mean uplift: %.3f points\n", 100 * posterior_mean(post)))
  cat(sprintf("95%% interval: %.3f to %.3f points\n",
              100 * interval[["low"]], 100 * interval[["high"]]))
  cat(sprintf("P(uplift > 0):          %.4f\n", prob_above(post, 0)))
  cat(sprintf("P(uplift > break-even): %.4f\n", prob_above(post, break_even)))
  cat(sprintf("Expected loss if you roll it out: $%s\n",
              format(round(loss$rollout_dollars), big.mark = ",")))
  cat(sprintf("Expected loss if you hold:        $%s\n\n",
              format(round(loss$hold_dollars), big.mark = ",")))

  cat("--- Part 4: what repeated checking does, under a true uplift of zero ---\n")
  cat("Both rules on the same look schedule, loss threshold $10,000.\n")
  for (looks in c(1, 2, 5, 10, 20)) {
    cat(sprintf("%2d look(s): p-value rule %.3f, loss rule %.3f\n", looks,
                peeking_false_positives(scenario$baseline, 20000, looks, runs = 1000),
                loss_rule_false_positives(scenario, 20000, looks, runs = 300)))
  }

  cat("\n--- Part 5: sharing strength across six segments ---\n")
  for (spread in c(0.002, 0.01, 0.04)) {
    cat(sprintf("True spread %.3f: partial pooling is closer %.2f of the time\n",
                spread, compare_pooling(scenario, 900, spread, runs = 200)))
  }

  cat("\n--- Part 6b: what one site can and cannot settle ---\n")
  for (n in c(1400, 2800, 6000, 31000)) {
    arms <- allocate(n, 0.5)
    mde <- minimum_detectable_effect(scenario$baseline, arms$control, arms$treated)
    cat(sprintf("%6d units: smallest detectable %.2f points, break-even %.2f points%s\n",
                n, 100 * mde, 100 * break_even,
                if (mde <= break_even) "  (settles it)" else ""))
  }
  cat(sprintf("Comparing whole groups of 400 at rho = 0.01 costs a factor of %.2f\n",
              cluster_design_effect(400, 0.01)))

  invisible(NULL)
}

if (sys.nframe() == 0) main()
