/*
 * Section 2c of the melanoma perception walkthrough: the space a neural
 * network built for itself.
 *
 * A convolutional network was trained to call melanoma or benign on the same
 * 10,000 photographs. Before its final decision it holds each image as 1,280
 * numbers. Those were squeezed to three with a truncated singular value
 * decomposition, which is few enough to plot, and this is that plot.
 *
 * The 48 lesions this site is licensed to show are drawn larger and can be
 * clicked. The other 9,952 are a sample of 2,000 drawn as a faint cloud, since
 * their photographs cannot be served from here.
 *
 * Provenance. assets/data/melanoma-cdnn.json is built from
 *   melnet/data/svd_data.csv                      the three components
 *   trust_calibration/data/features_predictions.csv  the network's probability
 * both recovered from the research archive. The network is EfficientNetB0,
 * ImageNet weights, fine-tuned, 224x224 input, one sigmoid output
 * (melnet/scripts/00_train_melnet.py:289-307). The components come from
 * TruncatedSVD(n_components=3, n_iter=7, random_state=42) over the
 * global-average-pool activations (melnet/scripts/plt_svd_logistic.py:45-57).
 *
 * The per-dimension separation figures below are computed from svd_data.csv
 * over all 10,000 images, as the area under the ROC curve for that one
 * component against the biopsy result.
 */

const CDNN_URL = "/assets/data/melanoma-cdnn.json";
const CDNN_IMAGES = "/assets/images/demos/mel-features/";

const AXES = [
  { key: "12", x: 0, y: 1, label: "1 and 2" },
  { key: "13", x: 0, y: 2, label: "1 and 3" },
  { key: "23", x: 1, y: 2, label: "2 and 3" },
];

const COLOURINGS = [
  { key: "truth", label: "Biopsy" },
  { key: "call", label: "Network" },
];

let space = null;

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------

function spaceMarkup() {
  const axisButtons = AXES.map((axis, i) => `
    <button type="button" class="cd-chip" data-axis="${axis.key}"
            aria-pressed="${i === 0}">${axis.label}</button>`).join("");
  const colourButtons = COLOURINGS.map((mode, i) => `
    <button type="button" class="cd-chip" data-colour="${mode.key}"
            aria-pressed="${i === 0}">${mode.label}</button>`).join("");

  return `
    <div class="cd-widget">
      <p class="cd-control-label">Dimensions</p>
      <div class="cd-chips" id="cd-axes" role="group" aria-label="Choose two dimensions">${axisButtons}</div>

      <p class="cd-control-label">Colour by</p>
      <div class="cd-chips" id="cd-colours" role="group" aria-label="Choose what the colour shows">${colourButtons}</div>

      <canvas id="cd-canvas" class="cd-canvas" width="520" height="520"
              role="img" aria-label="Lesions placed on two of the network's dimensions"></canvas>

      <p class="cd-key" id="cd-key"></p>

      <div class="cd-detail" id="cd-detail">
        <p class="cd-detail-hint">Click one of the solid points to see its lesion.</p>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

/* Shown records carry an id first, so the numbers sit one place further on. */
const value = (record, index) =>
  typeof record[0] === "string" ? record[index + 1] : record[index];

function bounds() {
  const axis = AXES.find((a) => a.key === space.axis);
  const every = space.data.cloud.concat(space.data.shown);
  const xs = every.map((r) => value(r, axis.x));
  const ys = every.map((r) => value(r, axis.y));
  /*
   * A handful of images sit far out on these components and min-max bounds let
   * them squash everything else into a corner. Trimming half a percent from
   * each end frames the bulk; the few points outside are clamped to the edge
   * rather than dropped, so nothing is hidden.
   */
  const span = (list) => {
    const sorted = list.slice().sort((a, b) => a - b);
    const cut = Math.floor(sorted.length * 0.005);
    const low = sorted[cut];
    const high = sorted[sorted.length - 1 - cut];
    const margin = (high - low) * 0.05;
    return [low - margin, high + margin];
  };
  return { axis, x: span(xs), y: span(ys) };
}

/*
 * Biopsy colouring is two flat classes. Network colouring is the model's own
 * probability, which is continuous, so it runs along one ramp rather than
 * being cut at a threshold the network never applied.
 */
function colourFor(record) {
  if (space.colour === "truth") {
    return value(record, 3) === 1
      ? "rgba(192, 57, 43, ALPHA)"
      : "rgba(106, 90, 205, ALPHA)";
  }
  const p = value(record, 4);
  const red = Math.round(106 + (192 - 106) * p);
  const green = Math.round(90 + (57 - 90) * p);
  const blue = Math.round(205 + (43 - 205) * p);
  return `rgba(${red}, ${green}, ${blue}, ALPHA)`;
}

function drawSpace() {
  const canvas = document.getElementById("cd-canvas");
  const context = canvas.getContext("2d");
  const size = canvas.width;
  const pad = 30;
  const { axis, x: xRange, y: yRange } = bounds();

  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  const toX = (v) =>
    pad + ((clamp(v, xRange[0], xRange[1]) - xRange[0]) / (xRange[1] - xRange[0])) * (size - 2 * pad);
  const toY = (v) =>
    size - pad - ((clamp(v, yRange[0], yRange[1]) - yRange[0]) / (yRange[1] - yRange[0])) * (size - 2 * pad);

  context.clearRect(0, 0, size, size);
  context.strokeStyle =
    getComputedStyle(document.body).getPropertyValue("--mel-rule").trim() || "#d8d4ee";
  context.lineWidth = 1;
  context.strokeRect(pad, pad, size - 2 * pad, size - 2 * pad);

  for (const record of space.data.cloud) {
    context.fillStyle = colourFor(record).replace("ALPHA", "0.22");
    context.beginPath();
    context.arc(toX(value(record, axis.x)), toY(value(record, axis.y)), 1.7, 0, Math.PI * 2);
    context.fill();
  }

  space.hits = [];
  for (const record of space.data.shown) {
    const sx = toX(value(record, axis.x));
    const sy = toY(value(record, axis.y));
    space.hits.push({ record, sx, sy });

    const chosen = space.selected === record[0];
    context.beginPath();
    context.arc(sx, sy, chosen ? 7 : 4.5, 0, Math.PI * 2);
    context.fillStyle = colourFor(record).replace("ALPHA", "0.95");
    context.fill();
    context.lineWidth = chosen ? 2.5 : 1;
    context.strokeStyle = chosen ? "#f0a265" : "rgba(255,255,255,0.75)";
    context.stroke();
  }

  const labels = [`Dimension ${axis.x + 1}`, `Dimension ${axis.y + 1}`];
  document.getElementById("cd-key").innerHTML = space.colour === "truth"
    ? `<span class="cd-key-benign">benign</span>
       <span class="cd-key-mal">melanoma</span>
       <span class="cd-key-note">${labels[0]} across, ${labels[1]} up</span>`
    : `<span class="cd-key-ramp"></span>
       <span class="cd-key-note">confident benign to confident melanoma &middot;
       ${labels[0]} across, ${labels[1]} up</span>`;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

function showDetail(record) {
  const id = record[0];
  const malignant = value(record, 3) === 1;
  const prediction = value(record, 4);
  const agrees = (prediction >= 0.5) === malignant;
  const split = space.data.splits[value(record, 5)];

  /*
   * The split matters. Most of these lesions were in the training set, so the
   * network's answer on them flatters it. Saying which is cheaper than
   * pretending every point is a fair test.
   */
  let caveat = "";
  if (split === "training") {
    caveat = agrees
      ? " It trained on this image, so that proves very little."
      : " It trained on this image and still missed it.";
  }

  document.getElementById("cd-detail").innerHTML = `
    <img class="cd-detail-img" src="${CDNN_IMAGES}${id}.jpg" alt="Lesion ${id}" />
    <div class="cd-detail-body">
      <p class="cd-detail-id">${id} &middot; ${split}</p>
      <p class="cd-detail-line">Biopsy: <strong>${malignant ? "melanoma" : "benign"}</strong></p>
      <p class="cd-detail-line">Network: <strong>${(prediction * 100).toFixed(0)}%</strong>
        chance of melanoma</p>
      <p class="cd-detail-verdict ${agrees ? "cd-agrees" : "cd-differs"}">
        ${agrees ? "The network called this one correctly." : "The network got this one wrong."}${caveat}
      </p>
    </div>`;
}

function onCanvasClick(event) {
  const canvas = document.getElementById("cd-canvas");
  const box = canvas.getBoundingClientRect();
  const scale = canvas.width / box.width;
  const px = (event.clientX - box.left) * scale;
  const py = (event.clientY - box.top) * scale;

  let best = null;
  let bestDistance = Infinity;
  for (const hit of space.hits) {
    const distance = (hit.sx - px) ** 2 + (hit.sy - py) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = hit;
    }
  }
  if (!best || bestDistance > 400) return; // 20px, in canvas units

  space.selected = best.record[0];
  showDetail(best.record);
  drawSpace();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function mountSpace(mount) {
  const response = await fetch(CDNN_URL);
  const data = await response.json();
  mount.innerHTML = spaceMarkup();

  space = { data, axis: "12", colour: "truth", selected: null, hits: [] };

  document.getElementById("cd-axes").addEventListener("click", (event) => {
    const button = event.target.closest(".cd-chip");
    if (!button) return;
    space.axis = button.dataset.axis;
    for (const other of document.querySelectorAll("#cd-axes .cd-chip")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    drawSpace();
  });

  document.getElementById("cd-colours").addEventListener("click", (event) => {
    const button = event.target.closest(".cd-chip");
    if (!button) return;
    space.colour = button.dataset.colour;
    for (const other of document.querySelectorAll("#cd-colours .cd-chip")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    drawSpace();
  });

  const canvas = document.getElementById("cd-canvas");
  canvas.addEventListener("click", onCanvasClick);

  drawSpace();
}

const spaceMount = document.getElementById("cd-mount");
if (spaceMount) {
  mountSpace(spaceMount).catch((error) => {
    spaceMount.innerHTML = '<p class="cv-failed">The network data could not be loaded.</p>';
    console.error(error);
  });
}
