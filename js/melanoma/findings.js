/*
 * Section 3 of the melanoma perception walkthrough: what the two sources agree
 * on, and what happens when you give a classifier both.
 *
 * Three widgets, in the order the argument runs:
 *
 *   mountAgreement()  — human estimates against computer-vision estimates, one
 *                       feature at a time, 1,400 of the 9,995 scored images.
 *   mountScores()     — the three classifiers' areas under the ROC curve.
 *   mountHyperplane() — why adding a dimension can make a boundary findable.
 *
 * Provenance.
 *
 *   The scatter is real. assets/data/melanoma-agreement.json is a 1,400-image
 *   random sample (seed 7) of btl_cv_data.csv, with the computer-vision columns
 *   put through the study's own abc_aligned and cv_btl_scale transforms so both
 *   axes sit on the same scale. No coefficients are printed: the preprint's
 *   text and its Figure 3 disagree on the colour-variance correlation, so the
 *   page describes the strength in words until that is settled.
 *
 *   The AUCs are the preprint's reported values from five-fold cross
 *   validation.
 *
 *   The hyperplane is a diagram. It uses invented points to show why a radial
 *   basis function kernel can find a boundary that no straight line in the
 *   original space could. It is not this dataset and the page says so.
 *
 * Deliberately linear: one block per widget, no shared machinery between them.
 */

const AGREEMENT_URL = "/assets/data/melanoma-agreement.json";

const FEATURES = [
  {
    key: "asymmetry",
    label: "Asymmetry",
    verdict: "The two track each other moderately. They agree about which " +
      "lesions are lopsided far more often than not, and still disagree on " +
      "plenty of individual images.",
  },
  {
    key: "border",
    label: "Border",
    verdict: "Much the same as asymmetry. Both are reading the outline, so " +
      "a moderate relationship is what you would expect.",
  },
  {
    key: "colour",
    label: "Colour",
    verdict: "Barely related at all. The algorithm measures how far the " +
      "pixel values spread. People seem to be answering a different " +
      "question, something closer to how many distinct colours they can " +
      "pick out.",
  },
];

// The preprint's five-fold cross-validation results.
const MODELS = [
  { label: "Human judgements", auc: 0.78, tone: "human" },
  { label: "Computer vision", auc: 0.81, tone: "machine" },
  { label: "Both together", auc: 0.85, tone: "both" },
];

// ---------------------------------------------------------------------------
// Widget 1: where the two sources agree
// ---------------------------------------------------------------------------

let agreement = null;

function agreementMarkup() {
  const tabs = FEATURES.map((feature, i) => `
    <button type="button" class="fd-tab" data-feature="${feature.key}"
            aria-pressed="${i === 0}">${feature.label}</button>`).join("");

  return `
    <div class="fd-scatter-widget">
      <div class="fd-tabs" role="group" aria-label="Choose a feature">${tabs}</div>
      <div class="fd-plot-frame">
        <span class="fd-axis-y">Human estimate, percentile</span>
        <canvas id="fd-canvas" class="fd-canvas" width="560" height="560"
                role="img" aria-label="Human estimates against computer-vision estimates"></canvas>
        <span class="fd-axis-x">Computer-vision estimate, percentile</span>
      </div>
      <p class="fd-key">
        <span class="fd-key-benign">benign</span>
        <span class="fd-key-malignant">melanoma</span>
        <span class="fd-key-trend">average human rank per tenth</span>
      </p>
      <p class="fd-verdict" id="fd-verdict"></p>
    </div>`;
}

function drawAgreement() {
  const canvas = document.getElementById("fd-canvas");
  const context = canvas.getContext("2d");
  const size = canvas.width;
  const pad = 34;
  const data = agreement.data.features[agreement.feature];
  const malignant = agreement.data.malignant;

  context.clearRect(0, 0, size, size);

  // Both axes are percentile ranks, so the box is 0 to 100 either way.
  const toX = (v) => pad + (v / 100) * (size - 2 * pad);
  const toY = (v) => size - pad - (v / 100) * (size - 2 * pad);

  const styles = getComputedStyle(document.body);
  const ink = styles.getPropertyValue("--mel-ink-soft").trim() || "#5c5c70";
  context.strokeStyle = styles.getPropertyValue("--mel-rule").trim() || "#d8d4ee";
  context.lineWidth = 1;
  context.strokeRect(pad, pad, size - 2 * pad, size - 2 * pad);
  context.strokeStyle = ink;
  context.globalAlpha = 0.45;

  // A faint diagonal: where every point would sit if the two orderings matched.
  context.save();
  context.setLineDash([6, 6]);
  context.beginPath();
  context.moveTo(toX(0), toY(0));
  context.lineTo(toX(100), toY(100));
  context.stroke();
  context.restore();
  context.globalAlpha = 1;

  // Both classes at the same weight, so the cloud's shape reads rather than
  // whichever class happens to be drawn last.
  for (const wanted of [0, 1]) {
    context.fillStyle = wanted
      ? "rgba(192, 57, 43, 0.42)"
      : "rgba(106, 90, 205, 0.42)";
    for (let i = 0; i < malignant.length; i++) {
      if (malignant[i] !== wanted) continue;
      context.beginPath();
      context.arc(toX(data.cv[i]), toY(data.btl[i]), 1.9, 0, Math.PI * 2);
      context.fill();
    }
  }

  drawTrend(context, data, toX, toY);
}

/*
 * A cloud of 1,400 points cannot show the difference between a moderate
 * relationship and a weak one: both read as noise. Binning the computer-vision
 * axis into tenths and plotting the mean human rank in each bin does show it.
 * A strong relationship climbs the diagonal, a weak one lies flat.
 *
 * The band is one standard error either side of each bin mean, so a flat line
 * cannot be mistaken for a noisy one.
 */
function drawTrend(context, data, toX, toY) {
  const bins = 10;
  const sums = new Array(bins).fill(0);
  const squares = new Array(bins).fill(0);
  const counts = new Array(bins).fill(0);

  for (let i = 0; i < data.cv.length; i++) {
    const bin = Math.min(bins - 1, Math.floor((data.cv[i] / 100) * bins));
    sums[bin] += data.btl[i];
    squares[bin] += data.btl[i] * data.btl[i];
    counts[bin] += 1;
  }

  const points = [];
  for (let bin = 0; bin < bins; bin++) {
    if (counts[bin] < 5) continue;
    const mean = sums[bin] / counts[bin];
    const variance = Math.max(0, squares[bin] / counts[bin] - mean * mean);
    points.push({
      x: ((bin + 0.5) / bins) * 100,
      mean,
      se: Math.sqrt(variance / counts[bin]),
    });
  }
  if (points.length < 2) return;

  const conn = getComputedStyle(document.body)
    .getPropertyValue("--mel-conn").trim() || "#1f7a6e";

  context.save();
  context.fillStyle = conn;
  context.globalAlpha = 0.18;
  context.beginPath();
  points.forEach((p, i) => {
    const y = toY(p.mean + p.se);
    if (i === 0) context.moveTo(toX(p.x), y);
    else context.lineTo(toX(p.x), y);
  });
  for (let i = points.length - 1; i >= 0; i--) {
    context.lineTo(toX(points[i].x), toY(points[i].mean - points[i].se));
  }
  context.closePath();
  context.fill();
  context.restore();

  context.save();
  context.strokeStyle = conn;
  context.lineWidth = 2.6;
  context.lineJoin = "round";
  context.beginPath();
  points.forEach((p, i) => {
    const y = toY(p.mean);
    if (i === 0) context.moveTo(toX(p.x), y);
    else context.lineTo(toX(p.x), y);
  });
  context.stroke();
  context.fillStyle = conn;
  for (const p of points) {
    context.beginPath();
    context.arc(toX(p.x), toY(p.mean), 3.2, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function setFeature(key) {
  agreement.feature = key;
  const feature = FEATURES.find((f) => f.key === key);
  document.getElementById("fd-verdict").textContent = feature.verdict;
  for (const button of document.querySelectorAll(".fd-tab")) {
    button.setAttribute("aria-pressed", String(button.dataset.feature === key));
  }
  drawAgreement();
}

async function mountAgreement(mount) {
  const response = await fetch(AGREEMENT_URL);
  const data = await response.json();
  mount.innerHTML = agreementMarkup();
  agreement = { data, feature: "asymmetry" };

  mount.querySelector(".fd-tabs").addEventListener("click", (event) => {
    const button = event.target.closest(".fd-tab");
    if (button) setFeature(button.dataset.feature);
  });

  setFeature("asymmetry");
}

// ---------------------------------------------------------------------------
// Widget 2: what each source is worth to a classifier
// ---------------------------------------------------------------------------

function mountScores(mount) {
  const floor = 0.5; // chance, for a balanced area under the ROC curve
  const ceiling = 0.9;
  const width = (auc) => ((auc - floor) / (ceiling - floor)) * 100;

  mount.innerHTML = `
    <div class="fd-scores">
      ${MODELS.map((model) => `
        <div class="fd-score fd-score-${model.tone}">
          <span class="fd-score-label">${model.label}</span>
          <span class="fd-score-track">
            <span class="fd-score-fill" style="width:${width(model.auc).toFixed(1)}%"></span>
          </span>
          <span class="fd-score-value">${model.auc.toFixed(2)}</span>
        </div>`).join("")}
      <p class="fd-score-scale"><span>0.50, chance</span><span>0.90</span></p>
    </div>`;
}

// ---------------------------------------------------------------------------
// Widget 3: why another dimension helps
// ---------------------------------------------------------------------------

const PLANE_HEIGHT = 0.42;

let lift = null;

/*
 * Two invented classes. One sits in the middle, the other forms a ring around
 * it, so in the flat view no straight line can divide them. Lifting each point
 * by its squared distance from the centre pushes the ring up and the middle
 * down, and then a flat plane does divide them. That is the whole idea behind
 * a radial basis function kernel.
 */
function makePoints() {
  const points = [];
  // A fixed sequence, so the picture is the same on every visit.
  let seed = 20250604;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 90; i++) {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * 0.46;
    points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, inner: true });
  }
  for (let i = 0; i < 130; i++) {
    const angle = random() * Math.PI * 2;
    const radius = 0.72 + random() * 0.26;
    points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, inner: false });
  }
  for (const point of points) {
    point.z = (point.x * point.x + point.y * point.y) * 0.95;
  }
  return points;
}

function liftMarkup() {
  return `
    <div class="fd-lift">
      <canvas id="fd-lift-canvas" class="fd-lift-canvas" width="560" height="350"
              role="img" aria-label="Points lifting out of a flat plane so a flat boundary can separate them"></canvas>
      <p class="fd-lift-caption" id="fd-lift-caption"></p>
      <div class="fd-lift-controls">
        <button type="button" class="fd-lift-btn" id="fd-lift-play">Lift it</button>
        <input type="range" id="fd-lift-scrub" class="fd-lift-scrub"
               min="0" max="1" step="0.01" value="0"
               aria-label="How far the points have lifted" />
      </div>
    </div>`;
}

/* Rotate about the vertical axis, then tilt. Cheap, and enough to read depth. */
function project(point, t, spin, size) {
  // Ends near 68 degrees. Shallower than this and height on screen stops
  // tracking height in the model, which is the one thing the picture has to
  // show.
  const tilt = 0.18 + t * 1.0;
  const cos = Math.cos(spin);
  const sin = Math.sin(spin);
  const rx = point.x * cos - point.y * sin;
  const ry = point.x * sin + point.y * cos;
  const rz = point.z * t;

  // 0.26 and the +45 keep the tallest lifted points inside the canvas at full
  // tilt. Anything larger clips the ring off the top of the frame.
  const scale = size.w * 0.26;
  return {
    sx: size.w / 2 + rx * scale,
    // The flat circle needs the frame's centre, the lifted bowl sits higher
    // in it, so the centre slides down as the points rise.
    sy: size.h / 2 + t * 52 + (ry * Math.cos(tilt) - rz * Math.sin(tilt)) * scale,
    depth: ry * Math.sin(tilt) + rz * Math.cos(tilt),
  };
}

function drawLift() {
  const canvas = document.getElementById("fd-lift-canvas");
  const context = canvas.getContext("2d");
  const size = { w: canvas.width, h: canvas.height };
  const { t, spin, points } = lift;
  context.clearRect(0, 0, size.w, size.h);

  const drawPoint = ({ point, at }) => {
    context.beginPath();
    context.arc(at.sx, at.sy, 4, 0, Math.PI * 2);
    context.fillStyle = point.inner ? "rgba(106, 90, 205, 0.92)" : "rgba(192, 57, 43, 0.88)";
    context.fill();
  };

  const placed = points
    .map((point) => ({ point, at: project(point, t, spin, size) }))
    .sort((a, b) => a.at.depth - b.at.depth);

  // The plane is opaque enough to hide what is behind it, so it has to be drawn
  // between the points it separates rather than before or after all of them.
  const below = placed.filter((p) => p.point.z * t <= PLANE_HEIGHT);
  const above = placed.filter((p) => p.point.z * t > PLANE_HEIGHT);

  below.forEach(drawPoint);

  if (t > 0.08) {
    const reach = 1.08;
    const corners = [
      { x: -reach, y: -reach, z: PLANE_HEIGHT },
      { x: reach, y: -reach, z: PLANE_HEIGHT },
      { x: reach, y: reach, z: PLANE_HEIGHT },
      { x: -reach, y: reach, z: PLANE_HEIGHT },
    ].map((corner) => project(corner, t, spin, size));

    const fade = Math.min(1, (t - 0.08) / 0.5);
    context.save();
    context.beginPath();
    context.moveTo(corners[0].sx, corners[0].sy);
    for (const corner of corners.slice(1)) context.lineTo(corner.sx, corner.sy);
    context.closePath();
    context.globalAlpha = fade * 0.12;
    context.fillStyle = "#1f7a6e";
    context.fill();
    context.restore();

    // Drawn as a grid rather than a solid sheet. A filled quad seen at this
    // angle covers a tall band of the screen and swallows the very separation
    // it is meant to show.
    context.save();
    context.globalAlpha = fade * 0.75;
    context.strokeStyle = "#1f7a6e";
    context.lineWidth = 1;
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const u = -reach + (2 * reach * i) / steps;
      const across = [
        project({ x: u, y: -reach, z: PLANE_HEIGHT }, t, spin, size),
        project({ x: u, y: reach, z: PLANE_HEIGHT }, t, spin, size),
      ];
      const along = [
        project({ x: -reach, y: u, z: PLANE_HEIGHT }, t, spin, size),
        project({ x: reach, y: u, z: PLANE_HEIGHT }, t, spin, size),
      ];
      for (const [from, to] of [across, along]) {
        context.beginPath();
        context.moveTo(from.sx, from.sy);
        context.lineTo(to.sx, to.sy);
        context.stroke();
      }
    }
    context.globalAlpha = fade;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(corners[0].sx, corners[0].sy);
    for (const corner of corners.slice(1)) context.lineTo(corner.sx, corner.sy);
    context.closePath();
    context.stroke();
    context.restore();
  }

  above.forEach(drawPoint);
}

function setLift(t) {
  lift.t = t;
  document.getElementById("fd-lift-scrub").value = String(t);
  document.getElementById("fd-lift-caption").innerHTML = t < 0.25
    ? "Flat on, these two groups are tangled. No straight line divides them."
    : "Lifted, a flat plane slides straight between them. The boundary was " +
      "always there, just not in two dimensions.";
  drawLift();
}

function mountHyperplane(mount) {
  mount.innerHTML = liftMarkup();
  lift = { t: 0, spin: 0.5, points: makePoints(), timer: null };

  const scrub = document.getElementById("fd-lift-scrub");
  scrub.addEventListener("input", () => {
    if (lift.timer) {
      clearInterval(lift.timer);
      lift.timer = null;
      document.getElementById("fd-lift-play").textContent = "Lift it";
    }
    setLift(Number(scrub.value));
  });

  document.getElementById("fd-lift-play").addEventListener("click", () => {
    if (lift.timer) clearInterval(lift.timer);
    const from = lift.t > 0.9 ? 0 : lift.t;
    let step = 0;
    const total = 70;
    lift.timer = setInterval(() => {
      step += 1;
      const p = Math.min(1, step / total);
      // Ease out, so it settles rather than stops dead.
      setLift(from + (1 - from) * (1 - Math.pow(1 - p, 3)));
      lift.spin += 0.012;
      if (p >= 1) {
        clearInterval(lift.timer);
        lift.timer = null;
        document.getElementById("fd-lift-play").textContent = "Again";
      }
    }, 28);
    document.getElementById("fd-lift-play").textContent = "Lifting";
  });

  setLift(0);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const scatterMount = document.getElementById("fd-scatter-mount");
if (scatterMount) {
  mountAgreement(scatterMount).catch((error) => {
    scatterMount.innerHTML = '<p class="cv-failed">The comparison data could not be loaded.</p>';
    console.error(error);
  });
}

const scoresMount = document.getElementById("fd-scores-mount");
if (scoresMount) mountScores(scoresMount);

const liftMount = document.getElementById("fd-lift-mount");
if (liftMount) mountHyperplane(liftMount);
