/*
 * Section 2c of the melanoma perception walkthrough, supporting widgets:
 * where the network's numbers come from, and what its three dimensions might
 * mean.
 *
 *   mountPipeline()   — three steps, from photograph to three numbers. A
 *                       diagram of the method, with invented bar heights.
 *   mountDimensions() — the lesions at each end of each dimension, with a
 *                       proposed reading. Real images, real ordering.
 *
 * What is real.
 *
 *   The exemplar strips are the study's own images sorted by their own
 *   component values, read from assets/data/melanoma-cdnn.json. The 48 lesions
 *   this site may show span almost the whole range of each component, from
 *   about the 1st to the 99th percentile of all 10,000, so the ends shown here
 *   are close to the true ends.
 *
 *   The names are not real. Nothing in the project ever assigned meanings to
 *   these dimensions, and these are readings proposed from looking at the
 *   strips below. Dimension 2 has no reading offered because none was
 *   convincing, which is itself worth seeing.
 *
 *   The pipeline diagram is a diagram. Bar heights are invented and the block
 *   count is illustrative. The numbers that matter, 1,280 activations reduced
 *   to 3 components, are the real ones.
 */

const METHOD_IMAGES = "/assets/images/demos/mel-features/";
const METHOD_DATA = "/assets/data/melanoma-cdnn.json";

/*
 * Readings for each component.
 *
 * Two of these are not mine. A 2024 conference talk on the companion General
 * Recognition Theory work reported a two-dimension reduction of the same
 * network's final activation layer and named the outputs "distinctiveness" and
 * "texture" (grt/presentations/virtual-mathpsyc/2024/intro.md). That was a
 * different reduction to a different number of dimensions, so the names are
 * carried over rather than inherited. They fit: the second component here
 * sorts almost perfectly on hair and visible skin surface, and the third on
 * how strongly the lesion reads against its background.
 *
 * The first component had no name then. It is not a perceptual feature at all:
 * it sorts on photographic artefacts, which makes it a filter rather than a
 * thing to teach. The 2024 notes anticipated exactly this risk, that a network
 * trained this way "teaches us the features of the dataset, not of melanoma".
 */
const READINGS = [
  {
    index: 0,
    name: "Photographic artefacts",
    note: "The low end is busy with things that are not skin: adhesive " +
      "colour patches, ink from a marker pen, the dark ring of a dermoscope. " +
      "The high end is a lesion alone in the frame. The component holding " +
      "the most variance is indexing how the photograph was taken rather " +
      "than what the lesion looks like, which makes it useful in a way a " +
      "feature would not be. It scores every image for artefact load, so the " +
      "worst offenders can be pulled out of a training set before they teach " +
      "a network, or a person, to recognise a sticker.",
    borrowed: false,
  },
  {
    index: 1,
    name: "Texture",
    note: "The low end is smooth, bare, evenly lit skin. The high end is " +
      "busy with body hair, measurement rulers, pores and blemishes. The " +
      "lesion is barely the subject of this one. It is the surface around " +
      "it that moves.",
    borrowed: true,
  },
  {
    index: 2,
    name: "Distinctiveness",
    note: "The low end is faint, small or washed out, often against hair or " +
      "reddened skin. The high end is dark, large and well defined, and " +
      "several of them are the sort of lesion that prompts a biopsy. Of the " +
      "three this one separates melanoma from benign best, which fits.",
    borrowed: true,
  },
];

const ENDS = 6;

let dims = null;

// ---------------------------------------------------------------------------
// Widget 1: from photograph to three numbers
// ---------------------------------------------------------------------------

const STEPS = [
  {
    title: "The image goes through the network",
    body: "A photograph enters as 224 by 224 pixels in three colour channels. " +
      "Each stage of the network reduces the picture and raises the number " +
      "of feature maps, so what began as raw pixels becomes an increasingly " +
      "abstract description.",
  },
  {
    title: "The last layer is read, not the answer",
    body: "Just before the network commits to melanoma or benign, every " +
      "feature map is averaged down to a single number. That gives 1,280 " +
      "numbers per image. This is the network's own description of the " +
      "lesion, and it is what gets collected rather than the yes or no that " +
      "follows it.",
  },
  {
    title: "1,280 numbers become 3",
    body: "Those 1,280 numbers do not vary independently. A singular value " +
      "decomposition finds the directions along which the 10,000 images " +
      "differ most, and the first three are kept. Every image becomes three " +
      "numbers, which is few enough to draw.",
  },
];

let pipeline = null;

function pipelineMarkup() {
  const blocks = Array.from({ length: 6 }, (_, i) =>
    `<div class="pl-block" style="--i:${i}"><span></span></div>`).join("");
  const bars = Array.from({ length: 48 }, (_, i) =>
    `<span class="pl-bar" style="--i:${i}"></span>`).join("");

  return `
    <div class="pl-widget">
      <div class="pl-stage" id="pl-stage">
        <div class="pl-row pl-row-net">
          <img class="pl-photo" src="${METHOD_IMAGES}ISIC_0011697.jpg" alt="A lesion entering the network" />
          <div class="pl-blocks">${blocks}</div>
        </div>
        <div class="pl-row pl-row-vector">
          <span class="pl-tag">1,280 values</span>
          <div class="pl-strip">${bars}</div>
        </div>
        <div class="pl-row pl-row-dims">
          <span class="pl-tag">3 components</span>
          <div class="pl-dots">
            <span class="pl-dot">1</span><span class="pl-dot">2</span><span class="pl-dot">3</span>
          </div>
        </div>
      </div>

      <p class="pl-step-title" id="pl-title"></p>
      <p class="pl-step-body" id="pl-body"></p>

      <div class="pl-controls">
        <button type="button" class="pl-btn" id="pl-prev">Back</button>
        <span class="pl-count" id="pl-count"></span>
        <button type="button" class="pl-btn" id="pl-next">Next</button>
      </div>
    </div>`;
}

function renderPipeline() {
  const step = STEPS[pipeline.step];
  document.getElementById("pl-title").textContent = step.title;
  document.getElementById("pl-body").textContent = step.body;
  document.getElementById("pl-count").textContent = `${pipeline.step + 1} of ${STEPS.length}`;
  document.getElementById("pl-stage").dataset.step = String(pipeline.step);
  document.getElementById("pl-prev").disabled = pipeline.step === 0;
  document.getElementById("pl-next").disabled = pipeline.step === STEPS.length - 1;
}

function mountPipeline(mount) {
  mount.innerHTML = pipelineMarkup();
  pipeline = { step: 0 };

  // Bar heights are decorative, but a fixed sequence beats a different
  // picture on every load.
  let seed = 991;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (const bar of mount.querySelectorAll(".pl-bar")) {
    bar.style.setProperty("--h", `${18 + random() * 82}%`);
  }

  document.getElementById("pl-next").addEventListener("click", () => {
    pipeline.step = Math.min(STEPS.length - 1, pipeline.step + 1);
    renderPipeline();
  });
  document.getElementById("pl-prev").addEventListener("click", () => {
    pipeline.step = Math.max(0, pipeline.step - 1);
    renderPipeline();
  });

  renderPipeline();
}

// ---------------------------------------------------------------------------
// Widget 2: what each dimension looks like
// ---------------------------------------------------------------------------

function dimensionsMarkup() {
  const tabs = READINGS.map((reading, i) => `
    <button type="button" class="cd-chip" data-dim="${reading.index}"
            aria-pressed="${i === 0}">Dimension ${reading.index + 1}</button>`).join("");

  return `
    <div class="dm-widget">
      <div class="cd-chips" id="dm-tabs" role="group" aria-label="Choose a dimension">${tabs}</div>

      <p class="dm-end-label">Lowest on this dimension</p>
      <div class="dm-strip" id="dm-low"></div>
      <p class="dm-end-label">Highest on this dimension</p>
      <div class="dm-strip" id="dm-high"></div>

      <p class="dm-name" id="dm-name"></p>
      <p class="dm-note" id="dm-note"></p>
    </div>`;
}

function renderDimension(index) {
  const reading = READINGS.find((r) => r.index === index);
  const sorted = dims.shown.slice().sort((a, b) => a[index + 1] - b[index + 1]);

  const strip = (records) => records.map((record) =>
    `<img class="dm-img" src="${METHOD_IMAGES}${record[0]}.jpg" alt="Lesion ${record[0]}" />`
  ).join("");

  document.getElementById("dm-low").innerHTML = strip(sorted.slice(0, ENDS));
  document.getElementById("dm-high").innerHTML = strip(sorted.slice(-ENDS));

  document.getElementById("dm-name").innerHTML = reading.borrowed
    ? `<strong>${reading.name}</strong><span class="dm-provenance">name carried over ` +
      "from the 2024 talk</span>"
    : `Proposed reading: <strong>${reading.name}</strong>`;
  document.getElementById("dm-note").textContent = reading.note;

  for (const button of document.querySelectorAll("#dm-tabs .cd-chip")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.dim) === index));
  }
}

async function mountDimensions(mount) {
  const response = await fetch(METHOD_DATA);
  const data = await response.json();
  mount.innerHTML = dimensionsMarkup();
  dims = { shown: data.shown };

  document.getElementById("dm-tabs").addEventListener("click", (event) => {
    const button = event.target.closest(".cd-chip");
    if (button) renderDimension(Number(button.dataset.dim));
  });

  renderDimension(0);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const pipelineMount = document.getElementById("pl-mount");
if (pipelineMount) mountPipeline(pipelineMount);

const dimensionsMount = document.getElementById("dm-mount");
if (dimensionsMount) {
  mountDimensions(dimensionsMount).catch((error) => {
    dimensionsMount.innerHTML = '<p class="cv-failed">The dimension data could not be loaded.</p>';
    console.error(error);
  });
}
