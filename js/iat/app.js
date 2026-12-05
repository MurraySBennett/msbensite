// Boot webR, load the analysis code, run the three panels.
//
// Everything statistical happens in R. This file is transport and layout only:
// it fetches the R sources and the GRIN weights, writes them into webR's virtual
// filesystem, hands the trial data across as a data frame, and renders what R
// prints. No analysis is duplicated in JavaScript -- if a number appears on the
// page, an R function produced it.

// Pinned, not `latest`. The version in this path is also the default baseUrl
// the module uses for its own wasm and R binaries, so one version string fixes
// the whole runtime. Keep it equal to the `webr` pin in package.json, which is
// what tests/test_webr.mjs runs against -- if they drift, the tested stack is
// not the shipped one. Bumping it means re-running test_webr.mjs and
// browser_task_check.mjs.
import { WebR } from 'https://webr.r-wasm.org/v0.6.1/webr.mjs';
// Drawing only. The numbers these take are the ones R returned; nothing in
// figures.js recomputes a result.
import { capacityResult, grinResult } from './figures.js';

const R_SOURCES = ['R/grin_r.R', 'R/capacity.R', 'R/capacity_classic.R',
                   'R/mrti.R', 'R/iat.R'];
const WEIGHTS = 'inst/weights/grin-cm-1.0.0.json';
// Where those two live relative to the page. `../` for the standalone preview,
// which is served from www/ with R/ and inst/ one level up; the deployed page
// sets `data-iat-data` on <html> to the site's own path for them. The paths
// above keep their R/ and inst/ prefixes either way, because webR's virtual
// filesystem uses them verbatim and `source()` inside R expects them.
const DATA_BASE = document.documentElement.dataset.iatData ?? '../';

const el = (id) => document.getElementById(id);
// Host pages name the status line differently (the explainer uses
// `task-status`, the harness uses `status`) and a page may have neither.
// Writing analysis results must not fail because a progress label is absent.
const status = (msg) => {
  const node = el('task-status') || el('status');
  if (node) node.textContent = msg;
};

let webR = null;
let shelter = null;
let booting = null;

/**
 * Boot webR and stage the analysis code inside it. Idempotent.
 *
 * Memoised on the promise rather than on `webR`. The guard used to be
 * `if (webR) return webR`, which is satisfied several awaits before `shelter`
 * is created -- so a second caller arriving during the boot got a module that
 * looked ready and failed on `shelter.captureR` with "shelter is null".
 */
export async function boot() {
  if (!booting) booting = bootOnce();
  return booting;
}

async function bootOnce() {
  status('starting R in your browser…');
  webR = new WebR({ interactive: false });
  await webR.init();

  // SharedArrayBuffer needs COOP/COEP headers, which this site does not set
  // (GRIN's ONNX runtime is pinned to non-threaded SIMD for the same reason).
  // webR falls back to a PostMessage channel automatically; report which one is
  // live, because the fallback is slower and that is worth knowing when a fit
  // feels sluggish rather than broken.
  const channel = typeof SharedArrayBuffer === 'undefined'
    ? 'PostMessage (no COOP/COEP headers)' : 'SharedArrayBuffer';
  const channelNode = el('channel');
  if (channelNode) channelNode.textContent = channel;

  status('installing jsonlite…');
  await webR.installPackages(['jsonlite']);

  status('loading the analysis code…');
  await webR.FS.mkdir('/work');
  await webR.FS.mkdir('/work/R');
  for (const path of R_SOURCES) {
    const buf = await (await fetch(`${DATA_BASE}${path}`)).arrayBuffer();
    await webR.FS.writeFile(`/work/${path}`, new Uint8Array(buf));
  }
  await webR.FS.mkdir('/work/inst');
  await webR.FS.mkdir('/work/inst/weights');
  const w = await (await fetch(`${DATA_BASE}${WEIGHTS}`)).arrayBuffer();
  await webR.FS.writeFile(`/work/${WEIGHTS}`, new Uint8Array(w));

  shelter = await new webR.Shelter();
  await webR.evalRVoid(`
    setwd("/work")
    for (f in c(${R_SOURCES.map((s) => `"${s}"`).join(', ')})) source(f)
    GRIN_W <- grin_load_weights("${WEIGHTS}")
    invisible(NULL)
  `);

  status('R is ready.');
  return webR;
}

/** Run R code and return everything it printed, as text. */
export async function runR(code) {
  const result = await shelter.captureR(code, { withAutoprint: true });
  try {
    return result.output
      .filter((o) => o.type === 'stdout' || o.type === 'stderr')
      .map((o) => o.data)
      .join('\n');
  } finally {
    shelter.purge();
  }
}

/**
 * Run R code whose last expression is a value, and return it parsed.
 *
 * Figures need vectors, and `runR` can only give back what R printed. Rather
 * than parse a console table, the value crosses as JSON text: `code` is
 * wrapped so that whatever it evaluates to is serialised by jsonlite, which
 * is already a dependency and already does this for the verdict read.
 *
 * `auto_unbox` turns R's length-one vectors into JSON scalars, so a single
 * number arrives as a number rather than as `[n]`. `digits = NA` keeps full
 * precision; the default rounds to four decimals, which is visible on a
 * curve. Anything R prints on the way -- a warning, a message -- would
 * corrupt the JSON, so the wrapper captures and discards it.
 */
export async function jsonR(code) {
  const text = await runR(`
    local({
      .v <- local({ ${code} })
      cat(jsonlite::toJSON(.v, auto_unbox = TRUE, digits = NA, na = "null"))
    })
    invisible(NULL)
  `);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`R did not return JSON (${e.message}): ${text.slice(0, 300)}`);
  }
}

/**
 * Push trial data into R as a data frame.
 *
 * Columns are passed as parallel arrays rather than as serialised JSON so the
 * shape is checked by R's own data.frame() rather than by a parser here.
 */
async function toR(name, columns) {
  const obj = await new webR.RObject(columns);
  await webR.objs.globalEnv.bind(name, obj);
  await webR.evalRVoid(`${name} <- as.data.frame(${name}, stringsAsFactors = FALSE)`);
}

/**
 * The capacity panel's R, as one snippet with the data frame's name as its only
 * variable. There are two call sites -- a real session binds `DET`, the
 * simulated one binds `det` -- and they were previously two copies of twelve
 * lines of sprintf. They had already drifted once, which is how the panel came
 * to print a C-scale point estimate beside a hazard-scale interval.
 *
 * The estimator is the published one: Nelson-Aalen C_AND with the
 * Houpt-Townsend UCIP test, from R/capacity_classic.R. The Beta-grid fit in
 * R/capacity.R returned a false directional verdict 22.5% of the time at this
 * session's trial count, always "super"; this one sits at its nominal 5%. See
 * the header of R/capacity_classic.R for the sweep.
 */
const capacityPanel = (frame) => `
  cap <<- capacity_classic_fit(${frame})
  cat(sprintf("AND capacity, Nelson-Aalen -- %s trials\\n",
              paste(sprintf("%s %d", names(cap$n_trials), cap$n_trials),
                    collapse = "   ")))
  cat(sprintf("  verdict: %s\\n", toupper(cap$verdict)))
  cat(sprintf("  C(t) over %.2f-%.2f s   mean %.2f   range [%.2f, %.2f]\\n",
              min(cap$curve$time), max(cap$curve$time), mean(cap$curve$C),
              min(cap$curve$C), max(cap$curve$C)))
  cat(sprintf("  Houpt-Townsend UCIP test   z %+.2f   p %.3f   (two-sided, %.2f)\\n",
              cap$test$z, cap$test$p, cap$alpha))
  cat("\\n")
  print(capacity_shortfall(cap))
  invisible(NULL)
`;

/** What `capacityResult` draws, read back off the fit `capacityPanel` left. */
const CAPACITY_FIGURE = `
  list(curves = cap$curves,
       curve = cap$curve[, c("time", "C")],
       verdict = cap$verdict,
       n_trials = as.list(cap$n_trials),
       needed = capacity_shortfall(cap)$needed_for_direction)
`;

/**
 * What `grinResult` draws, read back off the fit the GRT panel left in `fit`.
 *
 * Pulled out by name rather than by position. The twelve parameters arrive in
 * the order the ONNX graph names them, and `tools/export_weights.py` already
 * fails loudly if a retrained export renames a tensor -- this keeps the same
 * promise one layer up, so a reordered export is an error here rather than four
 * clouds silently drawn in the wrong places.
 */
const GRIN_FIGURE = `
  m <- setNames(fit$mean, fit$parameter)
  pull <- function(prefix) {
    nm <- paste0(prefix, "_", 0:3)
    if (!all(nm %in% names(m))) stop("GRIN parameter names changed: ", prefix)
    unname(m[nm])
  }
  list(zx = pull("zx"), zy = pull("zy"), rho = pull("rho"),
       p_corr = as.list(attr(fit, "p_corr")),
       p_sep = as.list(attr(fit, "p_sep")),
       trials = unname(attr(fit, "trials")))
`;

/**
 * Run all three analyses on one session's data and render the panels.
 *
 * @param {{confusion: number[], trials: number[]}} grt 4x4 counts, row-major.
 * @param {{rt: number[], condition: string[]}} detection correct target-present trials.
 * @param {{rt: number[], target: string[], irrelevant: string[]}} filtering single-target trials.
 * @param {{rt: number[], block: string[], correct: boolean[]}} iat compatible/incompatible blocks.
 */
export async function analyse({ grt, detection, filtering, iat }) {
  await boot();

  status('fitting GRIN…');
  await webR.objs.globalEnv.bind('CM', await new webR.RObject(grt.confusion));
  await webR.objs.globalEnv.bind('TR', await new webR.RObject(grt.trials));
  el('panel-grt').textContent = await runR(`
    fit <<- grin_fit(as.numeric(CM), trials = as.numeric(TR), w = GRIN_W)
    print(fit)
  `);
  if (el('fig-panel-grt')) {
    grinResult(el('fig-panel-grt'), await jsonR(GRIN_FIGURE));
  }

  status('estimating AND capacity…');
  await toR('DET', detection);
  el('panel-capacity').textContent = await runR(capacityPanel('DET'));
  // `cap` was assigned with <<-, so it outlives the shelter the fit ran in and
  // the figure can read it back without refitting.
  // The harness page has the <pre> but no figure host, so the read is skipped
  // rather than guarded inside the drawer -- a jsonR round trip is not free.
  if (el('fig-panel-capacity')) {
    capacityResult(el('fig-panel-capacity'), await jsonR(CAPACITY_FIGURE));
  }

  status('testing mean RT invariance…');
  await toR('FILT', filtering);
  el('panel-mrti').textContent = await runR(`print(mrti_test(FILT))`);

  status('scoring the IAT…');
  await toR('IATD', iat);
  el('panel-iat').textContent = await runR(`
    x <- iat_dscore(IATD)
    class(x) <- "iat_dscore"
    print(x)
  `);

  status('done — all four panels came out of R.');
}

/** Simulated session, for checking the pipeline without running the task. */
export async function analyseSimulated(nGrt = 10, nCond = 20, nIat = 20) {
  await boot();
  status('simulating a session in R…');
  const code = `
    set.seed(as.integer(Sys.time()) %% 100000L)
    cm <- t(sapply(1:4, function(s) {
      p <- rep(0.12, 4); p[s] <- 0.64
      rmultinom(1, ${nGrt}, p)[, 1]
    }))
    det <- rbind(
      data.frame(condition = "A",  rt = 0.3 + rexp(${nCond}, 3)),
      data.frame(condition = "B",  rt = 0.3 + rexp(${nCond}, 3)),
      data.frame(condition = "AB",
                 rt = 0.3 + 1.3 * pmax(rexp(${nCond}, 3), rexp(${nCond}, 3)))
    )
    filt <- do.call(rbind, lapply(c("t1", "t2"), function(tg) rbind(
      data.frame(target = tg, irrelevant = "i1", rt = 0.4 + rexp(${nCond} %/% 2, 4)),
      data.frame(target = tg, irrelevant = "i2", rt = 0.5 + rexp(${nCond} %/% 2, 4))
    )))
    iatd <- rbind(
      data.frame(block = "compatible",
                 rt = pmax(0.25, 0.6 + rnorm(${nIat}, 0, 0.18)),
                 correct = runif(${nIat}) > 0.05),
      data.frame(block = "incompatible",
                 rt = pmax(0.25, 0.75 + rnorm(${nIat}, 0, 0.18)),
                 correct = runif(${nIat}) > 0.05)
    )
    invisible(NULL)
  `;
  await webR.evalRVoid(code);

  el('panel-grt').textContent = await runR(`
    fit <<- grin_fit(cm, w = GRIN_W)
    print(fit)
  `);
  if (el('fig-panel-grt')) {
    grinResult(el('fig-panel-grt'), await jsonR(GRIN_FIGURE));
  }
  el('panel-capacity').textContent = await runR(capacityPanel('det'));
  // The harness page has the <pre> but no figure host, so the read is skipped
  // rather than guarded inside the drawer -- a jsonR round trip is not free.
  if (el('fig-panel-capacity')) {
    capacityResult(el('fig-panel-capacity'), await jsonR(CAPACITY_FIGURE));
  }
  el('panel-mrti').textContent = await runR(`print(mrti_test(filt))`);
  el('panel-iat').textContent = await runR(`
    x <- iat_dscore(iatd); class(x) <- "iat_dscore"; print(x)
  `);
  status('done — all four panels came out of R.');
}

// Expose for the page's buttons and for the headless check.
window.GRTDemo = { boot, analyse, analyseSimulated, runR: (c) => runR(c) };
