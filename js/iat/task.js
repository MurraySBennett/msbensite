// The task a visitor runs on themselves.
//
// Three phases over one 2x2 stimulus set (face age x word valence), following
// independent_IAT's design at a fraction of its length:
//
//   1. Identification  face above word, 4AFC on the age/valence combination.
//                      Produces the 4x4 confusion matrix GRIN fits.
//   2. Detection       three sub-blocks, each with a different target
//                      definition -- "old face", "negative word", and the
//                      conjunction "old face AND negative word". Present/absent
//                      response. The affirmative RTs from the three blocks are
//                      the A, B and AB conditions of AND capacity, and the
//                      single-target blocks also carry the mRTi contrast.
//   3. IAT foil        the conventional compatible/incompatible block pair.
//
// Trial counts are deliberately low. They are all in TRIALS below, in one place,
// so raising them is a single edit and can be exposed as a control later.

// Where the face images live, as a directory prefix. The default is the
// standalone preview's layout, where they sit beside this file; the deployed
// page sets `data-iat-assets` on <html> to point at the site's own asset tree.
// That one attribute is the whole difference between the two layouts.
const FACE_BASE = document.documentElement.dataset.iatAssets ?? 'stimuli/faces/';

// Set so that every panel can report something, rather than so the session is
// as short as possible. The binding constraints are mRTi's floor of 8 correct
// trials per cell (R/mrti.R:30) and AND capacity's need for roughly 30 per
// condition before its band is narrow enough to read. About 215 trials and
// five minutes.
export const TRIALS_QUICK = {
  identification: 12,      // per stimulus, x4 stimuli = 48 trials
  // The two single-target blocks do double duty: they are capacity's A and B
  // conditions, and they carry the mRTi contrast. mRTi splits them by the
  // irrelevant dimension and keeps only correct trials, so 20 present is what
  // clears 8 per cell with room for errors.
  // 24, not 20: balanced sampling puts exactly half in each mRTi cell, and
  // the correct-only filter then has to leave 8. 12 per cell survives an
  // error rate of a third, which is well past anything a real visitor shows.
  singlePresent: 24,       // per single-target block, x2 = 48
  singleAbsent: 12,        // per single-target block, x2 = 24
  // The conjunction is capacity's AB condition, and the one the whole capacity
  // panel rests on. A real study runs all four; this runs old+bad only.
  conjunctionPresent: 30,
  conjunctionAbsent: 15,
  iat: 25,                 // per block, x2 = 50 trials
};

// The long version, for anyone willing to sit through it.
//
// Capacity is why it exists, and the numbers are measured rather than cited.
// Against a real 0.7x per-channel cost, the Houpt-Townsend UCIP test the panel
// reports finds it 22% of the time at 24 target-present trials per condition,
// 58% at 60 and 77% at 100 (100 replications per cell,
// capacity-lab/data/sweeps.json). So the quick session's 24/24/30 abstains on
// anything short of a large effect, and 60 per condition is where a moderate
// one starts to come through.
//
// What no length a visitor will sit through buys: equivalence to UCIP, which
// needs 150-300 per condition. The page has to say so rather than imply that
// longer is enough.
//
// Resampling was considered and rejected on 2026-12-04, and the rejection has
// since been measured. Both estimators count trials and therefore believe
// whatever is handed to them as one. The Beta grid adds k and n-k to alpha and
// beta at each grid point (`update_sequential_state`), so k-fold resampling
// narrows the band by about sqrt(k) with no new information in it; the
// Houpt-Townsend variance is a sum over observations, so it shrinks the same
// way. Ten Gaussian pseudo-observations per real one, counted as trials, took
// the false "super" rate from 22.5% to 58.5% at 24 trials per condition, and it
// got worse with more real trials, not better (78.5% at 100). A smoothed
// estimate of F with the trial count left honest is a different and defensible
// idea; it is explored in capacity-lab/ and is not what the page does.
// Only the detection counts move. Identification and the IAT already answer at
// the quick counts, and lengthening a part that is not the bottleneck only buys
// a longer session. 368 trials, nine or ten minutes.
export const TRIALS_FULL = {
  ...TRIALS_QUICK,
  singlePresent: 60,       // x2 = 120
  singleAbsent: 30,        // x2 = 60
  conjunctionPresent: 60,
  conjunctionAbsent: 30,
};

// What the page runs unless the visitor asks for the long version. Named
// separately so `runSession`'s callers never have to know which is which.
export const TRIALS = TRIALS_QUICK;

// Paper timings, relaxed where a deadline would only punish an unpractised
// visitor. The identification deadline stays short because errors are what make
// the confusion matrix informative.
export const TIMING = {
  identificationExposureMs: 400,
  identificationDeadlineMs: 1500,
  detectionDeadlineMs: 4000,
  iatDeadlineMs: 4000,
  isiMs: 400,
  feedbackMs: 500,
};

const WORDS = {
  negative: ['Angry', 'Dirty', 'Evil', 'Grief', 'Hate', 'Pain'],
  positive: ['Cheer', 'Enjoy', 'Glad', 'Good', 'Happy', 'Love'],
};
const FACES = {
  young: ['yf1', 'yf2', 'yf3', 'ym1', 'ym2', 'ym3'],
  old: ['of1', 'of2', 'of3', 'om1', 'om2', 'om3'],
};

// Canonical stimulus order, matching GRIN's A1B1, A1B2, A2B1, A2B2. Factor A is
// age (young, old); factor B is valence (positive, negative). The analysis reads
// the confusion matrix in this order, so it is defined once and never re-derived.
export const STIMULI = [
  { key: 'young_pos', age: 'young', valence: 'positive' },
  { key: 'young_neg', age: 'young', valence: 'negative' },
  { key: 'old_pos', age: 'old', valence: 'positive' },
  { key: 'old_neg', age: 'old', valence: 'negative' },
];

// Response keys. Deliberately NOT independent_IAT's mapping
// (scripts/exp_config.R:67-68), which crossed age down the columns but let
// valence alternate across the rows. This one is fully crossed: valence is
// constant along a row, age along a column, so the four keys are a 2x2 of the
// stimulus space under the fingers. The confusion matrix is decoded through
// this object, so the analysis is unaffected either way.
//
//        bad     bad
//      E ---- | ---- I
//    young    |    old
//      F ---- | ---- J
//       good     good
const ID_KEYS = { e: 'young_neg', i: 'old_neg', f: 'young_pos', j: 'old_pos' };
const PRESENT_KEY = 'i';
const ABSENT_KEY = 'e';

const shuffle = (xs) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
// `n` draws from `pool`, each item used as near equally often as n allows.
// Random draws are not good enough anywhere the cell counts are the point:
// they leave the cells at n/k +/- a couple, which has cost this task a
// testable mRTi panel once already.
const spread = (pool, n) =>
  Array.from({ length: n }, (_, i) => pool[i % pool.length]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Draw a concrete face image and word for a stimulus cell. */
function realise(stim) {
  return {
    ...stim,
    face: pick(FACES[stim.age]),
    word: pick(WORDS[stim.valence]),
  };
}

// ---------------------------------------------------------------- presentation

/** One key label for the stage's mapping layer. `at` is its position class. */
function keyCellHtml(cell, at) {
  return `<div class="stage-corner is-${at}">
            <kbd>${cell.key}</kbd><span>${cell.text}</span>
          </div>`;
}

class Stage {
  constructor(root, footer = null) {
    this.root = root;
    this.footer = footer;
    // Two layers. Everything a trial draws goes in `content`, which is
    // rewritten constantly; `corners` holds the response mapping and must
    // survive that, so it is a sibling rather than part of the markup each
    // screen writes.
    this.root.innerHTML =
      '<div class="stage-corners" hidden></div><div class="stage-content"></div>';
    this.corners = this.root.querySelector('.stage-corners');
    this.content = this.root.querySelector('.stage-content');
    // Monotonic id, published on the stage as data-trial. The headless player
    // needs to answer each stimulus exactly once, and de-duplicating on the
    // stimulus content collides whenever two trials in a row show the same
    // face/word/prompt combination -- which stalled a run twice.
    this.trialId = 0;
    this.onKey = null;
    this.activeKeys = [];
    this._handler = (ev) => {
      const k = ev.key.toLowerCase();
      // Space scrolls the page by default, which jumps the stage out from
      // under the participant every time they advance a screen. Suppress the
      // default for any key the task is currently listening for, and only
      // those, so ordinary browsing keys still work between phases.
      if (this.activeKeys.includes(k)) ev.preventDefault();
      if (this.onKey) this.onKey(k, performance.now());
    };
    window.addEventListener('keydown', this._handler);
  }

  destroy() {
    window.removeEventListener('keydown', this._handler);
    this.clearKeys();
  }

  /**
   * Put the response keys in the persistent footer under the stage.
   *
   * They used to be drawn inside each stimulus screen, so they appeared and
   * vanished on every trial. `phase` is exposed as a data attribute for the
   * headless player, which would otherwise have to identify the phase by
   * matching the label text.
   */
  /**
   * The four-choice mapping, in the corners of the display it describes.
   *
   * The categorisation keys are a crossed 2x2 -- bad along the top, young down
   * the left -- so putting each one in its own corner makes the mapping a
   * picture rather than a list to memorise. `cells` is [E, I, F, J], reading
   * the corners left to right then top to bottom.
   *
   * The phase still goes on the footer even though the footer is hidden here:
   * it is what the headless player reads to know which mapping is live.
   */
  setCorners(phase, cells) {
    this.publishPhase(phase);
    const at = ['tl', 'tr', 'bl', 'br'];
    this.corners.innerHTML = cells.map((c, i) => keyCellHtml(c, at[i])).join('');
    this.corners.hidden = false;
  }

  /**
   * A two-choice mapping, on the left and right edges of the display.
   *
   * Same layer and same size as the four-choice corners, because the keys
   * belong to the display being described rather than to a strip underneath
   * it. Left and right rather than corners: the decision itself is a choice
   * between a left key and a right key, so the two labels sit where the keys
   * are.
   *
   * `targetHtml`, when given, is the block's target, drawn above the stimuli.
   * It goes in this layer rather than into each trial's markup for the same
   * reason the keys do: it belongs to the block, so it should not blink off
   * at every fixation, and a line that appears and vanishes inside the
   * centred column shifts the stimuli down the screen when it arrives.
   */
  setSides(phase, left, right, targetHtml = '') {
    this.publishPhase(phase);
    this.corners.innerHTML = (targetHtml ? `<div class="prompt">${targetHtml}</div>` : '')
      + keyCellHtml(left, 'ml') + keyCellHtml(right, 'mr');
    this.corners.hidden = false;
  }

  /**
   * The live mapping's name, on the footer, which is hidden throughout.
   *
   * The response keys are all drawn inside the stage now, so the footer
   * carries nothing a participant sees. It stays because the headless player
   * reads this attribute to know which mapping is live, and would otherwise
   * have to identify the phase by matching label text.
   */
  publishPhase(phase) {
    if (!this.footer) return;
    this.footer.dataset.phase = phase;
    this.footer.hidden = true;
    this.footer.innerHTML = '';
  }

  clearKeys() {
    this.corners.hidden = true;
    this.corners.innerHTML = '';
    if (!this.footer) return;
    this.footer.hidden = true;
    this.footer.innerHTML = '';
    delete this.footer.dataset.phase;
  }

  /**
   * A screen to read, advanced with space.
   *
   * The mapping layer is hidden here. It outlives trial rewrites by design,
   * which on a block break would otherwise leave the mapping the participant
   * has just finished with sitting around the screen that defines the next
   * one. Whichever block follows sets its own.
   */
  instructions(html) {
    this.corners.hidden = true;
    this.content.innerHTML = `<div class="instructions">${html}</div>`;
    return this.waitForKey([' ']);
  }

  /** A screen with nothing to answer -- the end of the run, or an error. */
  message(html) {
    this.corners.hidden = true;
    this.content.innerHTML = `<div class="instructions">${html}</div>`;
  }

  /** Resolve on the first key in `keys`, or at `deadline` ms with null. */
  waitForKey(keys, deadline = null) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      let timer = null;
      this.activeKeys = keys;
      const finish = (value) => {
        this.onKey = null;
        this.activeKeys = [];
        resolve(value);
      };
      this.onKey = (key, t) => {
        if (!keys.includes(key)) return;
        if (timer) clearTimeout(timer);
        finish({ key, rt: (t - t0) / 1000 });
      };
      if (deadline !== null) {
        timer = setTimeout(() => finish({ key: null, rt: deadline / 1000 }), deadline);
      }
    });
  }

  fixation() { this.content.innerHTML = '<div class="fixation">+</div>'; }
  blank() { this.content.innerHTML = ''; }

  showPair(item) {
    this.root.dataset.trial = String(++this.trialId);
    this.content.innerHTML = `
      <div class="stim-pair">
        <img class="stim-face" src="${FACE_BASE}${item.face}.jpg" alt="">
        <div class="stim-word">${item.word}</div>
      </div>`;
  }

  showSingle(item, which) {
    this.root.dataset.trial = String(++this.trialId);
    const inner = which === 'face'
      ? `<img class="stim-face" src="${FACE_BASE}${item.face}.jpg" alt="">`
      : `<div class="stim-word">${item.word}</div>`;
    this.content.innerHTML =
      `<div class="stim-pair">${inner}</div>
       <div class="feedback bad correction" hidden>&#10007;</div>`;
  }

  /**
   * Mark the response wrong and keep the trial open, item in place.
   *
   * The IAT corrects its errors rather than scoring them: the cross appears
   * under the item, the item stays, and the trial does not end until the
   * right key arrives. The trial id is bumped because that is how the
   * headless player knows a response is wanted, and one is.
   */
  requireCorrection() {
    const mark = this.content.querySelector('.correction');
    if (mark) mark.hidden = false;
    this.root.dataset.trial = String(++this.trialId);
  }

  feedback(ok) {
    this.content.innerHTML =
      `<div class="feedback ${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</div>`;
  }
}

// ---------------------------------------------------------------- phases

async function runIdentification(stage, n, onProgress) {
  // `n` trials of each of the four combinations, and within each combination
  // the six faces and six words spread evenly rather than drawn at random.
  // The combination counts were always exact; the items realising them were
  // not, so one face could turn up four times in a cell and another never,
  // which reads as an unbalanced task even where the design is balanced.
  const order = shuffle(STIMULI.flatMap((s) => {
    const faces = shuffle(spread(shuffle(FACES[s.age].slice()), n));
    const words = shuffle(spread(shuffle(WORDS[s.valence].slice()), n));
    return faces.map((face, i) => ({ ...s, face, word: words[i] }));
  }));
  // 4x4 counts, rows = presented stimulus, columns = response, both in the
  // canonical order above.
  const counts = STIMULI.map(() => STIMULI.map(() => 0));
  const trials = STIMULI.map(() => 0);

  // In the corners of the display rather than a list beneath it. The mapping
  // is a crossed 2x2 -- bad along the top, good along the bottom, young down
  // the left, old down the right -- so each key can sit in the corner that
  // means what it does, and the layout carries the rule instead of memory.
  stage.setCorners('id', [
    { key: 'E', text: 'young + bad' },
    { key: 'I', text: 'old + bad' },
    { key: 'F', text: 'young + good' },
    { key: 'J', text: 'old + good' },
  ]);

  for (let i = 0; i < order.length; i++) {
    // Already realised: the face and word were chosen when the order was
    // built, so that they could be balanced within each cell.
    const item = order[i];
    stage.fixation();
    await sleep(TIMING.isiMs);
    stage.showPair(item);
    const race = stage.waitForKey(Object.keys(ID_KEYS),
      TIMING.identificationDeadlineMs);
    // The pair is removed after a short exposure but the response window runs
    // on, which is what makes errors frequent enough for the matrix to be
    // informative.
    //
    // The handle must be cleared when the response arrives. Left uncancelled,
    // a response faster than the exposure lets this fire 400 ms later into
    // whatever is on screen by then -- the next trial's fixation, or the next
    // phase's instructions -- blanking it and stalling the run.
    const blank = setTimeout(() => { stage.blank(); },
      TIMING.identificationExposureMs);
    const { key } = await race;
    clearTimeout(blank);

    const si = STIMULI.findIndex((s) => s.key === item.key);
    trials[si] += 1;
    if (key) counts[si][STIMULI.findIndex((s) => s.key === ID_KEYS[key])] += 1;
    // A missed deadline leaves the row short of its trial count, which is
    // exactly what GRIN's per-stimulus `trials` input is for.
    onProgress(i + 1, order.length);
  }

  return { confusion: counts.flat(), trials };
}

/**
 * One detection block. `target` is 'A' (old face), 'B' (negative word) or
 * 'AB' (the conjunction).
 */
async function runDetectionBlock(stage, target, nPresent, nAbsent, onProgress,
                                 progressBase, progressTotal) {
  const isTarget = {
    A: (s) => s.age === 'old',
    B: (s) => s.valence === 'negative',
    AB: (s) => s.age === 'old' && s.valence === 'negative',
  }[target];

  const present = STIMULI.filter(isTarget);
  const absent = STIMULI.filter((s) => !isTarget(s));
  // Spread evenly over the qualifying stimuli rather than sampling each trial
  // independently. For a single-target block the two present stimuli differ
  // only on the irrelevant dimension, and those are exactly the two cells mRTi
  // compares -- drawing them at random left the cells at 10 +/- 2 and the
  // smaller one short of the 8 it needs. Balanced, they are 10 and 10.
  const order = shuffle([
    ...spread(present, nPresent),
    ...spread(absent, nAbsent),
  ]);

  const label = { A: '<b>old face</b>', B: '<b>bad word</b>',
                  AB: '<b>old face + bad word</b>' }[target];

  // Each block redefines the target, so each one gets its own break. Three
  // blocks running together with only a small line of prompt text changing
  // between them is how a participant ends up answering the previous block's
  // question for the first dozen trials of the next.
  await stage.instructions(
    `<h4>Next block</h4>
     <p class="target-call">Looking for: ${label}</p>
     <p><kbd>E</kbd> no &nbsp; <kbd>I</kbd> yes</p>
     <p>Answer as fast as you can.</p>
     <p class="hint">Press <kbd>space</kbd> when you are ready.</p>`);

  stage.setSides('detect', { key: 'E', text: 'no' }, { key: 'I', text: 'yes' },
                 `Looking for: ${label}`);

  const rows = [];
  for (let i = 0; i < order.length; i++) {
    const item = realise(order[i]);
    stage.fixation();
    await sleep(TIMING.isiMs);
    stage.showPair(item);
    const { key, rt } = await stage.waitForKey([PRESENT_KEY, ABSENT_KEY],
      TIMING.detectionDeadlineMs);
    const shouldBePresent = isTarget(item);
    const correct = key === (shouldBePresent ? PRESENT_KEY : ABSENT_KEY);
    rows.push({
      target, rt, correct, responded: key !== null,
      targetPresent: shouldBePresent,
      age: item.age, valence: item.valence,
    });
    onProgress(progressBase + i + 1, progressTotal);
  }
  return rows;
}

async function runIat(stage, n, onProgress, progressBase, progressTotal) {
  const rows = [];
  // Compatible first for everyone would confound block order with the effect,
  // so the pairing order is randomised per visitor.
  const blocks = shuffle(['compatible', 'incompatible']);

  await stage.instructions(
    `<h4>3. Sort</h4>
     <p>One item at a time, into two groups. The pairing changes halfway.</p>
     <p>Answer as fast as you can.</p>
     <p class="hint">Press <kbd>space</kbd>.</p>`);

  const mapping = (l, r) =>
    `<span class="key-cell"><kbd>E</kbd> ${l.text}</span>
     <span class="key-cell"><kbd>I</kbd> ${r.text}</span>`;

  let previous = null;
  for (const block of blocks) {
    // Compatible: young and positive share a key, old and negative share the
    // other. Incompatible swaps the valence pairing.
    const leftIsYoungPositive = block === 'compatible';
    const left = { key: 'E',
                   text: leftIsYoungPositive ? 'young / good' : 'young / bad' };
    const right = { key: 'I',
                    text: leftIsYoungPositive ? 'old / bad' : 'old / good' };

    // The swap is the whole experiment, and it is invisible from the items --
    // nothing about them changes, only which key they go to. So the second
    // break shows the mapping it is replacing next to the one taking over,
    // rather than just naming the new one and letting the participant
    // discover the change by getting a dozen trials wrong.
    await stage.instructions(previous
      ? `<h4>The pairing swaps</h4>
         <p>Same items. The keys they go to have changed.</p>
         <div class="swap">
           <div class="swap-row is-was">
             <span class="swap-when">before</span>${mapping(previous.left, previous.right)}
           </div>
           <div class="swap-row">
             <span class="swap-when">now</span>${mapping(left, right)}
           </div>
         </div>
         <p>Answer as fast as you can.</p>
         <p class="hint">Press <kbd>space</kbd> when you are ready.</p>`
      : `<h4>First pairing</h4>
         <div class="swap">
           <div class="swap-row">${mapping(left, right)}</div>
         </div>
         <p>Answer as fast as you can.</p>
         <p class="hint">Press <kbd>space</kbd> when you are ready.</p>`);
    stage.setSides('iat', left, right);
    previous = { left, right };

    // Single items, alternating dimension, as in a conventional IAT block.
    const items = shuffle(Array(n).fill(null).map((_, i) => {
      const s = pick(STIMULI);
      return { ...realise(s), which: i % 2 === 0 ? 'face' : 'word' };
    }));

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const category = item.which === 'face' ? item.age : item.valence;
      const leftCategories = leftIsYoungPositive
        ? ['young', 'positive'] : ['young', 'negative'];
      const correctKey = leftCategories.includes(category) ? 'e' : 'i';

      stage.fixation();
      await sleep(TIMING.isiMs);
      stage.showSingle(item, item.which);

      // Errors are corrected, not scored: a wrong key shows the cross and the
      // item stays until the right key arrives. So the latency recorded is the
      // time to the correct response, which already carries the cost of the
      // error -- which is why iat_dscore's 600 ms error penalty never fires on
      // these data. Every row reaching the analysis is a correct response.
      let rt = 0;
      let errors = 0;
      let answered = false;
      for (;;) {
        const r = await stage.waitForKey(['e', 'i'], TIMING.iatDeadlineMs);
        rt += r.rt;
        // No response inside the window at all: nothing to correct, and the
        // trial is dropped rather than left open indefinitely.
        if (r.key === null) break;
        if (r.key === correctKey) { answered = true; break; }
        errors += 1;
        stage.requireCorrection();
      }

      if (answered) {
        stage.feedback(true);
        await sleep(TIMING.feedbackMs);
        rows.push({ block, rt, correct: true, errors });
      }
      onProgress(progressBase + rows.length, progressTotal);
    }
  }
  return rows;
}

// ---------------------------------------------------------------- orchestration

/**
 * Run the whole session and return data in exactly the shapes `analyse()` takes.
 *
 * Capacity uses correct affirmative trials only: an error has no race to time,
 * and an absent trial has no target to detect.
 */
export async function runSession(root, onProgress = () => {}, trials = TRIALS,
                                 footer = null) {
  const stage = new Stage(root, footer);
  try {
    // The conjunction block is longer than the two single-target blocks, so
    // the three carry their own counts rather than sharing one.
    const detectionBlocks = [
      { target: 'A', present: trials.singlePresent, absent: trials.singleAbsent },
      { target: 'B', present: trials.singlePresent, absent: trials.singleAbsent },
      { target: 'AB', present: trials.conjunctionPresent,
        absent: trials.conjunctionAbsent },
    ];
    const nDet = detectionBlocks.reduce((n, b) => n + b.present + b.absent, 0);
    // Counted per task, not across the session. "Trial 150 of 215" says
    // little; "task 2 of 3, trial 33 of 117" says where you are and how much
    // of this particular thing is left.
    const TASKS = [
      { label: 'Name the pair', n: trials.identification * 4 },
      { label: 'Find the target', n: nDet },
      { label: 'Sort', n: trials.iat * 2 },
    ];
    const report = (i) => (n) =>
      onProgress(n, TASKS[i].n,
                 { index: i + 1, count: TASKS.length, label: TASKS[i].label });

    // One overview up front, so the keys are seen before the first trial
    // rather than learned during it.
    await stage.instructions(
      `<h4>Three short parts</h4>
       <p>Keep your fingers on <kbd>E</kbd> <kbd>F</kbd> <kbd>J</kbd> <kbd>I</kbd>.</p>
       <p><b>1. Name the pair.</b> A face over a word, shown briefly.<br>
          <kbd>E</kbd> young+bad &nbsp; <kbd>I</kbd> old+bad<br>
          <kbd>F</kbd> young+good &nbsp; <kbd>J</kbd> old+good</p>
       <p><b>2. Find the target.</b> Each block names one.<br>
          <kbd>E</kbd> no &nbsp; <kbd>I</kbd> yes</p>
       <p><b>3. Sort.</b> One item at a time, into two groups.<br>
          <kbd>E</kbd> left &nbsp; <kbd>I</kbd> right</p>
       <p class="hint">Go fast. Mistakes are expected.
          Press <kbd>space</kbd> to start.</p>`);

    await stage.instructions(
      `<h4>1. Name the pair</h4>
       <div class="legend">
         <span><kbd>E</kbd> young+bad</span><span><kbd>I</kbd> old+bad</span>
         <span><kbd>F</kbd> young+good</span><span><kbd>J</kbd> old+good</span>
       </div>
       <p>Answer as fast as you can.</p>
       <p class="hint">Press <kbd>space</kbd>.</p>`);
    const grt = await runIdentification(stage, trials.identification, report(0));

    await stage.instructions(
      `<h4>2. Find the target</h4>
       <p>Each block names a target. Is it there?</p>
       <p><kbd>E</kbd> no &nbsp; <kbd>I</kbd> yes</p>
       <p>Answer as fast as you can.</p>
       <p class="hint">Press <kbd>space</kbd>.</p>`);

    let detRows = [];
    let detDone = 0;
    const detReport = report(1);
    for (const blk of detectionBlocks) {
      detRows = detRows.concat(await runDetectionBlock(
        stage, blk.target, blk.present, blk.absent, detReport, detDone, nDet));
      detDone += blk.present + blk.absent;
    }

    const iatRows = await runIat(stage, trials.iat, report(2), 0,
                                 trials.iat * 2);

    stage.message('<h4>Done</h4><p>Working out your results…</p>');

    // Capacity: correct affirmative trials from the three target definitions.
    const cap = detRows.filter((r) => r.targetPresent && r.correct && r.responded);
    const detection = {
      rt: cap.map((r) => r.rt),
      condition: cap.map((r) => r.target),
    };

    // mRTi: the two single-target blocks, asking whether RT for a fixed target
    // varies with the level of the dimension that is irrelevant to it.
    const filt = detRows.filter(
      (r) => r.target !== 'AB' && r.targetPresent && r.correct && r.responded);
    const filtering = {
      rt: filt.map((r) => r.rt),
      target: filt.map((r) => r.target),
      irrelevant: filt.map((r) => (r.target === 'A' ? r.valence : r.age)),
    };

    const iat = {
      rt: iatRows.map((r) => r.rt),
      block: iatRows.map((r) => r.block),
      correct: iatRows.map((r) => r.correct),
    };

    return { grt, detection, filtering, iat, raw: { detRows, iatRows } };
  } finally {
    stage.destroy();
  }
}
