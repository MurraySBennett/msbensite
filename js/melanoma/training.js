/*
 * Section 5 of the melanoma perception walkthrough: a sketch of the training
 * paradigm the scale makes possible.
 *
 * This widget simulates a procedure that has not been run. It is here because
 * the proposal is hard to picture from a description and easy to see as a
 * trace: pick a pair of lesions a chosen distance apart on the measured scale,
 * ask which is more asymmetrical, and move that distance in or out depending
 * on whether the learner got it right.
 *
 * What is real and what is not:
 *
 *   Real — the eight lesions and their positions, which are the study's own
 *   published asymmetry estimates, and the choice rule, which is the fitted
 *   Bradley-Terry-Luce model. A gap of g on the scale gives a correct answer
 *   with probability 1/(1 + exp(-g)) at a sensitivity of 1.
 *
 *   Invented — the learner. Sensitivity climbs over trials along a plain
 *   learning curve so the staircase has something to track. No human has done
 *   this task, and the page says so.
 *
 * Deliberately linear: data, the staircase, the drawing, then boot.
 */

const TRAIN_ROOT = "/assets/images/demos/mel-features/";

/* [isic id, published asymmetry strength on the log scale] */
const LADDER = [
  ["ISIC_0000306", -1.239],
  ["ISIC_0047008", -0.619],
  ["ISIC_0046597", -0.496],
  ["ISIC_0014925", -0.132],
  ["ISIC_0009939", 0.051],
  ["ISIC_0011127", 0.303],
  ["ISIC_0010874", 0.758],
  ["ISIC_0011697", 1.229],
];

const TRIALS = 60;

// Three correct answers narrow the gap, one wrong widens it. The usual
// three-down one-up staircase, which settles near 79% correct.
const DOWN = 3;

const START_GAP = 2.2;
const MIN_GAP = 0.12;
const MAX_GAP = 2.6;

let training = null;

const logistic = (x) => 1 / (1 + Math.exp(-x));

/*
 * Sensitivity over trials. A learner who starts around chance-plus and
 * improves, levelling off. Entirely invented, and only here so the staircase
 * has a moving target to chase.
 */
const sensitivityAt = (trial) => 0.55 + 1.75 * (1 - Math.exp(-trial / 18));

function runSession() {
  const trace = [];
  let gap = START_GAP;
  let run = 0;
  let stepSize = 0.42;

  for (let trial = 0; trial < TRIALS; trial++) {
    const correct = Math.random() < logistic(gap * sensitivityAt(trial));
    trace.push({ trial, gap, correct });

    if (correct) {
      run += 1;
      if (run >= DOWN) {
        run = 0;
        gap = Math.max(MIN_GAP, gap - stepSize);
        stepSize = Math.max(0.1, stepSize * 0.92);
      }
    } else {
      run = 0;
      gap = Math.min(MAX_GAP, gap + stepSize);
      stepSize = Math.max(0.1, stepSize * 0.92);
    }
  }
  return trace;
}

/* The closest real pair on the ladder to a requested gap. */
function pairForGap(gap) {
  let best = null;
  let bestError = Infinity;
  for (let i = 0; i < LADDER.length; i++) {
    for (let j = i + 1; j < LADDER.length; j++) {
      const error = Math.abs(Math.abs(LADDER[j][1] - LADDER[i][1]) - gap);
      if (error < bestError) {
        bestError = error;
        best = [i, j];
      }
    }
  }
  return best;
}

function trainingMarkup() {
  return `
    <div class="tr-widget">
      <canvas id="tr-canvas" class="tr-canvas" width="620" height="240"
              role="img" aria-label="The gap between the two lesions narrowing over trials"></canvas>
      <p class="tr-axis"><span>trial 1</span><span>trial ${TRIALS}</span></p>

      <div class="tr-pair-row">
        <div class="tr-pair">
          <img id="tr-left" class="tr-pair-img" alt="The easier comparison lesion" />
          <img id="tr-right" class="tr-pair-img" alt="The harder comparison lesion" />
        </div>
        <p class="tr-readout" id="tr-readout">
          Run a session to watch the task tighten.
        </p>
      </div>

      <div class="tr-controls">
        <button type="button" class="tr-btn" id="tr-run">Run a session</button>
        <input type="range" id="tr-scrub" class="tr-scrub" min="0" max="${TRIALS - 1}"
               step="1" value="0" aria-label="Step through the session" />
      </div>
    </div>`;
}

function drawTrace() {
  const canvas = document.getElementById("tr-canvas");
  const context = canvas.getContext("2d");
  const { w, h } = { w: canvas.width, h: canvas.height };
  const pad = 26;
  const { trace, cursor } = training;
  context.clearRect(0, 0, w, h);

  const styles = getComputedStyle(document.body);
  const rule = styles.getPropertyValue("--mel-rule").trim() || "#d8d4ee";
  const accent = styles.getPropertyValue("--mel-accent").trim() || "#6a5acd";
  const soft = styles.getPropertyValue("--mel-ink-soft").trim() || "#5c5c70";

  const toX = (i) => pad + (i / (TRIALS - 1)) * (w - 2 * pad);
  const toY = (g) => pad + (1 - (g - MIN_GAP) / (MAX_GAP - MIN_GAP)) * (h - 2 * pad);

  context.strokeStyle = rule;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(pad, pad);
  context.lineTo(pad, h - pad);
  context.lineTo(w - pad, h - pad);
  context.stroke();

  context.save();
  context.fillStyle = soft;
  context.font = "11px Inter, sans-serif";
  context.fillText("easy, far apart", pad + 4, pad + 12);
  context.fillText("hard, close together", pad + 4, h - pad - 6);
  context.restore();

  if (!trace.length) return;

  const shown = trace.slice(0, cursor + 1);

  context.strokeStyle = accent;
  context.lineWidth = 2;
  context.lineJoin = "round";
  context.beginPath();
  shown.forEach((point, i) => {
    const x = toX(point.trial);
    const y = toY(point.gap);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.stroke();

  for (const point of shown) {
    context.beginPath();
    context.arc(toX(point.trial), toY(point.gap), 2.6, 0, Math.PI * 2);
    context.fillStyle = point.correct ? "#1f7a6e" : "#c0392b";
    context.fill();
  }

  const head = shown[shown.length - 1];
  context.beginPath();
  context.arc(toX(head.trial), toY(head.gap), 5.5, 0, Math.PI * 2);
  context.fillStyle = accent;
  context.fill();
}

function showTrial() {
  const point = training.trace[training.cursor];
  if (!point) return;
  const [i, j] = pairForGap(point.gap);
  document.getElementById("tr-left").src = TRAIN_ROOT + LADDER[i][0] + ".jpg";
  document.getElementById("tr-right").src = TRAIN_ROOT + LADDER[j][0] + ".jpg";

  const chance = logistic(point.gap * sensitivityAt(point.trial));
  document.getElementById("tr-readout").innerHTML =
    `Trial ${point.trial + 1}. The two lesions sit <strong>${point.gap.toFixed(2)}</strong> ` +
    `apart on the measured scale, which the model says this learner calls correctly ` +
    `<strong>${Math.round(chance * 100)}%</strong> of the time. ` +
    (point.correct ? "They got it right." : "They got it wrong, so the next pair moves further apart.");

  document.getElementById("tr-scrub").value = String(training.cursor);
  drawTrace();
}

function mountTraining(mount) {
  mount.innerHTML = trainingMarkup();
  training = { trace: runSession(), cursor: 0, timer: null };

  for (const [id] of LADDER) new Image().src = TRAIN_ROOT + id + ".jpg";

  document.getElementById("tr-scrub").addEventListener("input", (event) => {
    if (training.timer) {
      clearInterval(training.timer);
      training.timer = null;
      document.getElementById("tr-run").textContent = "Run again";
    }
    training.cursor = Number(event.target.value);
    showTrial();
  });

  document.getElementById("tr-run").addEventListener("click", () => {
    if (training.timer) clearInterval(training.timer);
    training.trace = runSession();
    training.cursor = 0;
    document.getElementById("tr-run").textContent = "Running";
    training.timer = setInterval(() => {
      if (training.cursor >= TRIALS - 1) {
        clearInterval(training.timer);
        training.timer = null;
        document.getElementById("tr-run").textContent = "Run again";
        return;
      }
      training.cursor += 1;
      showTrial();
    }, 110);
  });

  showTrial();
}

const trainingMount = document.getElementById("tr-mount");
if (trainingMount) mountTraining(trainingMount);

// ---------------------------------------------------------------------------
// Second widget: the same selection rule, run on the network's dimension
// ---------------------------------------------------------------------------

/*
 * If difficulty can be set by distance along a scale, it does not have to be a
 * human scale. The network's third component orders the same images quite
 * differently, so a learner trained along it would see a different sequence of
 * pairs and would be learning a distinction people do not already draw.
 *
 * Over all 9,995 scored images that component correlates +0.06 with the human
 * asymmetry scale, +0.20 with border and +0.28 with colour. It is close to
 * none of them, which is what makes it worth training on and also what makes
 * the result impossible to guess.
 *
 * [isic id, percentile on the human asymmetry scale, percentile on the
 *  network's third component] — both ranks taken within all 9,995 images.
 */
const ORDERINGS = [
  ["ISIC_0000274", 18, 98], ["ISIC_0000306", 3, 19], ["ISIC_0000516", 51, 58],
  ["ISIC_0000526", 91, 0], ["ISIC_0000558", 33, 32], ["ISIC_0001743", 41, 32],
  ["ISIC_0001832", 77, 84], ["ISIC_0002184", 4, 51], ["ISIC_0002295", 66, 71],
  ["ISIC_0003046", 1, 64], ["ISIC_0003910", 39, 75], ["ISIC_0004075", 98, 31],
  ["ISIC_0005377", 41, 42], ["ISIC_0007622", 23, 74], ["ISIC_0009488", 84, 77],
  ["ISIC_0009791", 8, 67], ["ISIC_0009931", 97, 95], ["ISIC_0009939", 54, 86],
  ["ISIC_0010251", 73, 90], ["ISIC_0010295", 40, 95], ["ISIC_0010364", 65, 78],
  ["ISIC_0010707", 92, 36], ["ISIC_0010724", 37, 33], ["ISIC_0010818", 19, 62],
  ["ISIC_0010874", 86, 82], ["ISIC_0010958", 49, 56], ["ISIC_0011127", 67, 77],
  ["ISIC_0011697", 97, 79], ["ISIC_0011703", 96, 78], ["ISIC_0011930", 93, 24],
  ["ISIC_0012260", 34, 13], ["ISIC_0013672", 70, 21], ["ISIC_0013778", 50, 40],
  ["ISIC_0014013", 95, 81], ["ISIC_0014766", 98, 18], ["ISIC_0014922", 55, 73],
  ["ISIC_0014925", 43, 57], ["ISIC_0023811", 89, 49], ["ISIC_0046331", 20, 89],
  ["ISIC_0046458", 15, 85], ["ISIC_0046597", 24, 84], ["ISIC_0046647", 54, 96],
  ["ISIC_0046693", 26, 65], ["ISIC_0047008", 19, 89], ["ISIC_1605945", 95, 54],
  ["ISIC_2108849", 90, 81], ["ISIC_2850215", 89, 77], ["ISIC_2916754", 83, 74],
];

const SOURCES = [
  { key: 1, label: "The human scale", blurb: "measured asymmetry" },
  { key: 2, label: "The network's dimension", blurb: "its third component" },
];

/* The pair whose rank distance on a given ordering is closest to the target. */
function pairAtDistance(column, target) {
  let best = null;
  let bestError = Infinity;
  for (let i = 0; i < ORDERINGS.length; i++) {
    for (let j = i + 1; j < ORDERINGS.length; j++) {
      const error = Math.abs(Math.abs(ORDERINGS[j][column] - ORDERINGS[i][column]) - target);
      if (error < bestError) {
        bestError = error;
        best = ORDERINGS[i][column] < ORDERINGS[j][column] ? [i, j] : [j, i];
      }
    }
  }
  return best;
}

function sourcesMarkup() {
  const panels = SOURCES.map((source) => `
    <div class="sr-panel">
      <p class="sr-panel-label">${source.label}<span>${source.blurb}</span></p>
      <div class="sr-pair">
        <img class="sr-img" id="sr-${source.key}-lo" alt="The lower lesion on ${source.label}" />
        <img class="sr-img" id="sr-${source.key}-hi" alt="The higher lesion on ${source.label}" />
      </div>
    </div>`).join("");

  return `
    <div class="sr-widget">
      <label class="sr-label" for="sr-gap">How far apart the two lesions sit</label>
      <input type="range" id="sr-gap" class="sr-gap" min="8" max="90" step="1" value="55" />
      <p class="sr-value" id="sr-value"></p>
      <div class="sr-panels">${panels}</div>
      <p class="sr-note">
        Same rule, same image set, two different orders. A learner trained along
        the network's dimension would spend their time on distinctions nobody
        asked people about.
      </p>
    </div>`;
}

function renderSources(target) {
  document.getElementById("sr-value").innerHTML =
    `<strong>${target}</strong> percentile points apart`;
  for (const source of SOURCES) {
    const [lo, hi] = pairAtDistance(source.key, target);
    document.getElementById(`sr-${source.key}-lo`).src = TRAIN_ROOT + ORDERINGS[lo][0] + ".jpg";
    document.getElementById(`sr-${source.key}-hi`).src = TRAIN_ROOT + ORDERINGS[hi][0] + ".jpg";
  }
}

function mountSources(mount) {
  mount.innerHTML = sourcesMarkup();
  const slider = document.getElementById("sr-gap");
  slider.addEventListener("input", () => renderSources(Number(slider.value)));
  renderSources(Number(slider.value));
}

const sourcesMount = document.getElementById("sr-mount");
if (sourcesMount) mountSources(sourcesMount);
