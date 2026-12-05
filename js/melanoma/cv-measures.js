/*
 * Section 2b of the melanoma perception walkthrough: the computer-vision
 * measures, shown on six lesions.
 *
 * Three views over the same lesion, one per feature:
 *
 *   asymmetry — the mask, centred and turned so its long axis lies flat, with
 *               its own mirror laid over it and the part that fails to overlap
 *               shaded. That overlap failure is the measure.
 *   border    — the lesion outline against a circle of the same perimeter.
 *   colour    — the lesion pixels alone, with the spread of each Lab channel.
 *
 * Where the numbers come from. Every figure displayed is read from
 * assets/images/demos/mel-features/cv-measures.json, produced by running the
 * pipeline in melanoma-identification/pwc/cv over these six images. The canvas
 * work here is presentation only and never computes a number, so the picture
 * and the figure beside it cannot drift apart.
 *
 * Those numbers are NOT the published btl_cv_data.csv estimates. The committed
 * pipeline is a later, corrected version of the code that produced those.
 *
 * The masks ship as PNGs beside the photographs. `_aligned` is the mask already
 * centred and rotated, which is the exact raster OpenCV folded, so the fold
 * drawn here is the one that was measured.
 *
 * Deliberately linear: data, loading, then one render function per view.
 */

const CV_ROOT = "/assets/images/demos/mel-features/";

const FEATURES = [
  { key: "asymmetry", label: "Asymmetry" },
  { key: "border", label: "Border" },
  { key: "colour", label: "Colour" },
];

// Lab channel names, in the order OpenCV returns them.
const LAB = ["Lightness", "Green to red", "Blue to yellow"];

const PAINT = {
  mask: "#6a5acd",
  mirror: "#f0a265",
  clash: "#c0392b",
  outline: "#6a5acd",
  circle: "#1f7a6e",
};

let cv = null;

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${src}`));
    image.src = src;
  });
}

/* Draw into an offscreen canvas and hand back its pixels. */
function pixelsOf(image) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/* A mask PNG is white where the lesion is. Reduce it to one byte per pixel. */
function maskBytes(imageData) {
  const { data, width, height } = imageData;
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4] > 127 ? 1 : 0;
  return { bits: out, width, height };
}

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------

function cvMarkup(records) {
  const thumbs = records.map((record, i) => `
    <button type="button" class="cv-thumb" data-index="${i}"
            aria-pressed="${i === 0}" title="Lesion ${i + 1}">
      <img src="${CV_ROOT}${record.id}.jpg" alt="Lesion ${i + 1} of ${records.length}" loading="lazy" />
    </button>`).join("");

  const tabs = FEATURES.map((feature, i) => `
    <button type="button" class="cv-tab" data-feature="${feature.key}"
            aria-pressed="${i === 0}">${feature.label}</button>`).join("");

  return `
    <div class="cv-widget">
      <p class="cv-pick-label">Pick a lesion</p>
      <div class="cv-thumbs" role="group" aria-label="Choose a lesion">${thumbs}</div>

      <div class="cv-tabs" role="group" aria-label="Choose a feature">${tabs}</div>

      <canvas id="cv-canvas" class="cv-canvas" width="512" height="384"
              role="img" aria-label="The measurement drawn on the lesion"></canvas>

      <p class="cv-readout" id="cv-readout"></p>
      <p class="cv-working" id="cv-working"></p>
    </div>`;
}

// ---------------------------------------------------------------------------
// The three views
// ---------------------------------------------------------------------------

/*
 * Asymmetry. The aligned mask in purple, its mirror in orange, and the pixels
 * belonging to exactly one of the two in red. The red fraction is the measure.
 */
function drawAsymmetry(context, record, axis) {
  const { bits, width, height } = cv.masks[record.id].aligned;
  const image = context.createImageData(width, height);
  const out = image.data;

  const mirrorOf = (x, y) =>
    axis === "x" ? (height - 1 - y) * width + x : y * width + (width - 1 - x);

  const paint = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [mr, mg, mb] = paint(PAINT.mask);
  const [cr, cg, cb] = paint(PAINT.clash);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const here = y * width + x;
      const lesion = bits[here];
      const mirror = bits[mirrorOf(x, y)];
      const at = here * 4;

      if (lesion && mirror) {
        out[at] = mr; out[at + 1] = mg; out[at + 2] = mb; out[at + 3] = 235;
      } else if (lesion || mirror) {
        out[at] = cr; out[at + 1] = cg; out[at + 2] = cb; out[at + 3] = 245;
      } else {
        out[at] = 0; out[at + 1] = 0; out[at + 2] = 0; out[at + 3] = 0;
      }
    }
  }

  context.putImageData(image, 0, 0);

  // The fold line, so it is obvious which way the mirror went.
  context.save();
  context.strokeStyle = PAINT.mirror;
  context.setLineDash([9, 7]);
  context.lineWidth = 2;
  context.beginPath();
  if (axis === "x") {
    context.moveTo(0, height / 2);
    context.lineTo(width, height / 2);
  } else {
    context.moveTo(width / 2, 0);
    context.lineTo(width / 2, height);
  }
  context.stroke();
  context.restore();
}

/*
 * Border. The photograph dimmed, the lesion outline over it, and a circle of
 * the same perimeter drawn from the lesion's centroid. The gap between the two
 * shapes is what compactness measures.
 */
function drawBorder(context, record) {
  const { width, height } = context.canvas;
  context.globalAlpha = 0.45;
  context.drawImage(cv.photos[record.id], 0, 0, width, height);
  context.globalAlpha = 1;

  const mask = cv.masks[record.id].mask;
  const edge = context.createImageData(width, height);
  const [r, g, b] = [
    parseInt(PAINT.outline.slice(1, 3), 16),
    parseInt(PAINT.outline.slice(3, 5), 16),
    parseInt(PAINT.outline.slice(5, 7), 16),
  ];

  // An outline is the mask minus its own erosion: any lesion pixel touching a
  // background pixel in the four directions.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const here = y * width + x;
      if (!mask.bits[here]) continue;
      const inside =
        mask.bits[here - 1] && mask.bits[here + 1] &&
        mask.bits[here - width] && mask.bits[here + width];
      if (inside) continue;
      for (const at of [here, here - 1, here + 1, here - width, here + width]) {
        const p = at * 4;
        edge.data[p] = r; edge.data[p + 1] = g; edge.data[p + 2] = b;
        edge.data[p + 3] = 255;
      }
    }
  }

  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  layer.getContext("2d").putImageData(edge, 0, 0);
  context.drawImage(layer, 0, 0);

  const [cx, cy] = record.border.centroid;
  context.save();
  context.strokeStyle = PAINT.circle;
  context.lineWidth = 3;
  context.setLineDash([10, 6]);
  context.beginPath();
  context.arc(cx, cy, record.border.circleRadius, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

/* Colour. The lesion pixels alone, everything else dropped. */
function drawColour(context, record) {
  const photo = pixelsOf(cv.photos[record.id]);
  const mask = cv.masks[record.id].mask;

  for (let i = 0; i < mask.bits.length; i++) {
    if (!mask.bits[i]) photo.data[i * 4 + 3] = 0;
  }
  context.putImageData(photo, 0, 0);
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

function render() {
  const record = cv.records[cv.index];
  const canvas = document.getElementById("cv-canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.clearRect(0, 0, canvas.width, canvas.height);

  const readout = document.getElementById("cv-readout");
  const working = document.getElementById("cv-working");

  if (cv.feature === "asymmetry") {
    drawAsymmetry(context, record, cv.axis);
    const value = cv.axis === "x" ? record.asymmetry.x : record.asymmetry.y;
    readout.innerHTML =
      `Folded ${cv.axis === "x" ? "top over bottom" : "left over right"}, ` +
      `<strong>${(value * 100).toFixed(1)}%</strong> of the shape misses itself.`;
    working.innerHTML =
      `Top over bottom ${(record.asymmetry.x * 100).toFixed(1)}%, left over right ` +
      `${(record.asymmetry.y * 100).toFixed(1)}%. The feature estimate is the ` +
      `average of the two, <strong>${record.asymmetry.mean.toFixed(3)}</strong>. ` +
      `Red is the part that fails to overlap.`;
  } else if (cv.feature === "border") {
    drawBorder(context, record);
    readout.innerHTML =
      `Border irregularity <strong>${record.border.irregularity.toFixed(3)}</strong>.`;
    working.innerHTML =
      `The outline runs ${record.border.perimeter.toLocaleString("en-AU")} pixels ` +
      `around an area of ${record.border.area.toLocaleString("en-AU")} pixels. The green ` +
      `circle has that same perimeter. Compactness is 4&pi;A/P&sup2; = ` +
      `${record.border.compactness.toFixed(3)}, and a perfect circle would score 1, ` +
      `so irregularity is what is left over.`;
  } else {
    drawColour(context, record);
    const bars = record.colour.sd.map((sd, i) => `
      <span class="cv-bar">
        <span class="cv-bar-label">${LAB[i]}</span>
        <span class="cv-bar-track"><span class="cv-bar-fill" style="width:${Math.min(100, sd * 2.5)}%"></span></span>
        <span class="cv-bar-value">${sd.toFixed(1)}</span>
      </span>`).join("");
    readout.innerHTML =
      `Colour variance <strong>${record.colour.rms.toFixed(2)}</strong>.`;
    working.innerHTML =
      "Everything outside the mask is dropped, the rest is converted to Lab " +
      "colour space, and the spread of each channel is measured." +
      `<span class="cv-bars">${bars}</span>` +
      "The estimate combines the three.";
  }

  for (const button of document.querySelectorAll(".cv-thumb")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.index) === cv.index));
  }
  for (const button of document.querySelectorAll(".cv-tab")) {
    button.setAttribute("aria-pressed", String(button.dataset.feature === cv.feature));
  }
}

/* The asymmetry view alternates between the two folds on its own. */
function startFoldCycle() {
  setInterval(() => {
    if (cv.feature !== "asymmetry") return;
    cv.axis = cv.axis === "x" ? "y" : "x";
    render();
  }, 2600);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function mountCv(mount) {
  const response = await fetch(CV_ROOT + "cv-measures.json");
  const payload = await response.json();
  const records = payload.images;

  mount.innerHTML = cvMarkup(records);

  const photos = {};
  const masks = {};
  await Promise.all(records.map(async (record) => {
    const [photo, mask, aligned] = await Promise.all([
      loadImage(`${CV_ROOT}${record.id}.jpg`),
      loadImage(`${CV_ROOT}${record.id}_mask.png`),
      loadImage(`${CV_ROOT}${record.id}_aligned.png`),
    ]);
    photos[record.id] = photo;
    masks[record.id] = {
      mask: maskBytes(pixelsOf(mask)),
      aligned: maskBytes(pixelsOf(aligned)),
    };
  }));

  cv = { records, photos, masks, index: 0, feature: "asymmetry", axis: "x" };

  mount.querySelector(".cv-thumbs").addEventListener("click", (event) => {
    const button = event.target.closest(".cv-thumb");
    if (!button) return;
    cv.index = Number(button.dataset.index);
    render();
  });

  mount.querySelector(".cv-tabs").addEventListener("click", (event) => {
    const button = event.target.closest(".cv-tab");
    if (!button) return;
    cv.feature = button.dataset.feature;
    render();
  });

  render();
  startFoldCycle();
}

const cvMount = document.getElementById("cv-mount");
if (cvMount) {
  mountCv(cvMount).catch((error) => {
    cvMount.innerHTML =
      '<p class="cv-failed">The measurement figures could not be loaded.</p>';
    console.error(error);
  });
}
