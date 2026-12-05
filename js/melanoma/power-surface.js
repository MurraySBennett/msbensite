/*
 * Section 2's method band: choosing a sample size by simulating the experiment.
 *
 * There is no closed-form power calculation for "will the comparison graph come
 * out connected". So the study simulated the whole experiment instead, over a
 * grid of designs: 15 image-pool sizes by 25 trial counts, 100 runs per cell,
 * 37,500 simulated experiments in all. Each run drew random pairs, fitted the
 * model, and recorded whether every image ended up joined to every other and
 * how well the true order came back.
 *
 * That grid is a surface, which is why this is drawn in three dimensions. The
 * line running across it is the Pareto frontier: for each pool size, the
 * cheapest trial count still reaching a 95% chance of one connected graph.
 * Where that line crosses 10,000 images is where the study's 40,500 trials
 * came from.
 *
 * All numbers below are the simulation's own, summarised from
 * melanoma-identification/pwc/btl_sim/simulation_p10-250_images5000-75000.csv.
 * The frontier uses the same definition as that project's 01_plt_pareto.py,
 * which also drew its frontier in hot pink.
 *
 * Caveat the page states: the simulation ran at one hundredth scale, so a cell
 * labelled 10,000 images and 45,000 trials was simulated as 100 images and 450
 * trials. The ratio is what carries over.
 */

const GRID = {
  pools: [5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000, 45000, 50000, 55000, 60000, 65000, 70000, 75000],
  trials: [4500, 9000, 13500, 18000, 22500, 27000, 31500, 36000, 40500, 45000, 49500, 54000, 58500, 63000, 67500, 72000, 76500, 81000, 85500, 90000, 94500, 99000, 103500, 108000, 112500],
  // Mean over 100 simulated experiments per cell. Rows are pool sizes,
  // columns are trial counts. Generated from the simulation CSV, not typed.
  connected: [
    [0,0.21,0.83,0.98,0.98,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [0,0,0,0.03,0.34,0.75,0.83,0.9,0.97,0.98,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [0,0,0,0,0,0,0.11,0.24,0.54,0.61,0.82,0.93,0.88,0.98,0.98,0.98,0.99,1,1,1,1,1,1,1,1],
    [0,0,0,0,0,0,0,0,0.04,0.09,0.18,0.35,0.58,0.69,0.75,0.87,0.91,0.93,0.94,0.99,0.99,0.99,1,1,0.99],
    [0,0,0,0,0,0,0,0,0,0,0,0.03,0.09,0.22,0.3,0.37,0.57,0.55,0.8,0.83,0.89,0.87,0.95,0.93,0.95],
    [0,0,0,0,0,0,0,0,0,0,0,0,0.01,0.01,0.01,0.07,0.21,0.3,0.37,0.44,0.54,0.67,0.75,0.86,0.85],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.01,0.03,0.04,0.16,0.2,0.25,0.32,0.5,0.53],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.01,0.01,0.03,0.08,0.19,0.25],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.02],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  ],
  // For each pool size: [images, fewest trials reaching 95%, the value there].
  // Pool sizes above 25,000 never reach it inside the simulated trial range.
  frontier: [
    [5000, 18000, 0.98],
    [10000, 40500, 0.97],
    [15000, 63000, 0.98],
    [20000, 90000, 0.99],
    [25000, 103500, 0.95],
  ],
};

const CHOSEN = { pool: 10000, trials: 40500 };

// Pool sizes past 45,000 never leave the floor inside the simulated trial
// range, so they are left out of the drawing. Stated in the caption.
const SHOWN_POOLS = 9;

/*
 * Sequential, single-hue, in the site's own indigo. P(connected) runs from
 * nothing to certain, so the ramp should be ordered rather than diverging: pale
 * where the design fails, saturated where it works.
 */
const RAMP = [
  [0.0, [238, 240, 250]],
  [0.5, [160, 148, 224]],
  [1.0, [74, 60, 150]],
];
// Amber against indigo, so the frontier reads at any angle.
const FRONTIER_INK = "#e07a3f";

const CANVAS = { w: 660, h: 460 };

let surface = null;

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

function project(nx, ny, nz) {
  const { azimuth, elevation } = surface;
  const cos = Math.cos(azimuth);
  const sin = Math.sin(azimuth);
  const rx = nx * cos - ny * sin;
  const ry = nx * sin + ny * cos;

  const scale = CANVAS.w * 0.235;
  return {
    sx: CANVAS.w / 2 + rx * scale,
    sy: CANVAS.h / 2 + 62 + (ry * Math.cos(elevation) - nz * Math.sin(elevation)) * scale,
    depth: ry * Math.sin(elevation) + nz * Math.cos(elevation),
  };
}

/* Grid indices to the unit cube the projection works in. */
const toNx = (i) => (i / (SHOWN_POOLS - 1)) * 2 - 1;
const toNy = (j) => (j / (GRID.trials.length - 1)) * 2 - 1;
const toNz = (v) => v * 0.92;

function rampColour(v) {
  let lo = RAMP[0];
  let hi = RAMP[RAMP.length - 1];
  for (let k = 0; k < RAMP.length - 1; k++) {
    if (v >= RAMP[k][0] && v <= RAMP[k + 1][0]) {
      lo = RAMP[k];
      hi = RAMP[k + 1];
      break;
    }
  }
  const t = hi[0] === lo[0] ? 0 : (v - lo[0]) / (hi[0] - lo[0]);
  const channel = (k) => Math.round(lo[1][k] + (hi[1][k] - lo[1][k]) * t);
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function drawSurface() {
  const canvas = document.getElementById("ps-canvas");
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, CANVAS.w, CANVAS.h);

  const z = GRID.connected;
  const quads = [];
  for (let i = 0; i < SHOWN_POOLS - 1; i++) {
    for (let j = 0; j < GRID.trials.length - 1; j++) {
      const corners = [
        project(toNx(i), toNy(j), toNz(z[i][j])),
        project(toNx(i + 1), toNy(j), toNz(z[i + 1][j])),
        project(toNx(i + 1), toNy(j + 1), toNz(z[i + 1][j + 1])),
        project(toNx(i), toNy(j + 1), toNz(z[i][j + 1])),
      ];
      const mean = (z[i][j] + z[i + 1][j] + z[i + 1][j + 1] + z[i][j + 1]) / 4;
      quads.push({
        corners,
        fill: rampColour(mean),
        depth: corners.reduce((sum, c) => sum + c.depth, 0) / 4,
      });
    }
  }
  quads.sort((a, b) => a.depth - b.depth);

  for (const quad of quads) {
    context.beginPath();
    context.moveTo(quad.corners[0].sx, quad.corners[0].sy);
    for (const corner of quad.corners.slice(1)) context.lineTo(corner.sx, corner.sy);
    context.closePath();
    context.fillStyle = quad.fill;
    context.fill();
    context.strokeStyle = "rgba(40, 30, 70, 0.1)";
    context.lineWidth = 0.6;
    context.stroke();
  }

  drawFrontier(context);
  drawChosen(context);
  drawAxes(context);
}

/* The cheapest design at each pool size that still clears 95%. */
function drawFrontier(context) {
  const points = GRID.frontier.map(([pool, trials, value]) => {
    const i = GRID.pools.indexOf(pool);
    const j = GRID.trials.indexOf(trials);
    return project(toNx(i), toNy(j), toNz(value) + 0.02);
  });

  context.save();
  context.strokeStyle = FRONTIER_INK;
  context.lineWidth = 2.6;
  context.lineJoin = "round";
  context.beginPath();
  points.forEach((p, k) => (k === 0 ? context.moveTo(p.sx, p.sy) : context.lineTo(p.sx, p.sy)));
  context.stroke();

  for (const p of points) {
    context.beginPath();
    context.arc(p.sx, p.sy, 4, 0, Math.PI * 2);
    context.fillStyle = FRONTIER_INK;
    context.fill();
    context.strokeStyle = "rgba(255,255,255,0.9)";
    context.lineWidth = 1.2;
    context.stroke();
  }
  context.restore();
}

/* Where the study landed. */
function drawChosen(context) {
  const i = GRID.pools.indexOf(CHOSEN.pool);
  const j = GRID.trials.indexOf(CHOSEN.trials);
  const value = GRID.connected[i][j];
  const at = project(toNx(i), toNy(j), toNz(value) + 0.02);
  const above = project(toNx(i), toNy(j), toNz(value) + 0.18);

  // Lean the callout toward whichever side has more room, so it cannot run
  // off the canvas or sit on top of an axis label.
  const lean = above.sx < CANVAS.w / 2 ? 30 : -30;
  const tipX = above.sx + lean;

  context.save();
  context.strokeStyle = "#2b2b3a";
  context.lineWidth = 1.3;
  context.setLineDash([4, 3]);
  context.beginPath();
  context.moveTo(at.sx, at.sy);
  context.lineTo(above.sx, above.sy);
  context.lineTo(tipX, above.sy);
  context.stroke();
  context.setLineDash([]);

  context.font = "600 12px Inter, sans-serif";
  context.textAlign = lean > 0 ? "left" : "right";
  const text = "the study: 10,000 images, 40,500 trials";
  const pad = 4;
  const width = context.measureText(text).width;
  context.fillStyle = "rgba(255, 255, 255, 0.82)";
  context.fillRect(lean > 0 ? tipX + 2 : tipX - width - 2 - pad, above.sy - 11,
    width + pad * 2, 15);
  context.fillStyle = "#2b2b3a";
  context.fillText(text, tipX + (lean > 0 ? pad + 2 : -pad - 2), above.sy);
  context.restore();
}

/*
 * Axis labels sit outside the base square in model space, so they stay on the
 * correct side of the surface however it is turned, then get clamped to the
 * canvas. Placing them relative to the canvas centre instead put them on top
 * of the surface whenever it sat off-centre.
 */
function drawAxes(context) {
  const near = project(-1, -1, 0);
  const right = project(1, -1, 0);
  const far = project(-1, 1, 0);

  context.save();
  context.strokeStyle = "rgba(60, 55, 85, 0.35)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(right.sx, right.sy);
  context.lineTo(near.sx, near.sy);
  context.lineTo(far.sx, far.sy);
  context.stroke();

  context.font = "11px Inter, sans-serif";
  const draw = (modelX, modelY, text) => {
    const at = project(modelX, modelY, 0);
    const x = Math.max(8, Math.min(CANVAS.w - 8, at.sx));
    const y = Math.max(14, Math.min(CANVAS.h - 8, at.sy));
    context.textAlign = x < CANVAS.w * 0.33 ? "left" : x > CANVAS.w * 0.67 ? "right" : "center";

    const width = context.measureText(text).width;
    const boxX = context.textAlign === "left" ? x - 3
      : context.textAlign === "right" ? x - width - 3 : x - width / 2 - 3;
    context.fillStyle = "rgba(255, 255, 255, 0.78)";
    context.fillRect(boxX, y - 10, width + 6, 14);
    context.fillStyle = "rgba(60, 55, 85, 0.95)";
    context.fillText(text, x, y);
  };
  draw(0, -1.42, "images, 5,000 to 45,000");
  draw(-1.42, 0, "trials, 4,500 to 112,500");
  context.restore();
}

// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------

function mountSurface(mount) {
  mount.innerHTML = `
    <div class="ps-widget">
      <canvas id="ps-canvas" class="ps-canvas" width="${CANVAS.w}" height="${CANVAS.h}"
              role="img" aria-label="Chance of one connected graph, as a surface over image count and trial count, with the Pareto frontier marked"></canvas>
      <p class="ps-key">
        <span class="ps-key-low">never connects</span>
        <span class="ps-key-bar"></span>
        <span class="ps-key-high">always connects</span>
        <span class="ps-key-front">cheapest design reaching 95%</span>
      </p>
      <div class="ps-controls">
        <label class="ps-slider-label" for="ps-spin">Turn it</label>
        <input type="range" id="ps-spin" class="ps-spin" min="-180" max="180" step="1" value="34" />
      </div>
    </div>`;

  surface = { azimuth: (34 * Math.PI) / 180, elevation: 0.58, dragging: false, lastX: 0, lastY: 0 };

  const canvas = document.getElementById("ps-canvas");
  const spin = document.getElementById("ps-spin");

  spin.addEventListener("input", () => {
    surface.azimuth = (Number(spin.value) * Math.PI) / 180;
    drawSurface();
  });

  /* Drag to orbit. Vertical drag changes the tilt, horizontal the spin. */
  canvas.addEventListener("pointerdown", (event) => {
    surface.dragging = true;
    surface.lastX = event.clientX;
    surface.lastY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!surface.dragging) return;
    surface.azimuth += (event.clientX - surface.lastX) * 0.01;
    surface.elevation = Math.max(0.12, Math.min(1.35,
      surface.elevation + (event.clientY - surface.lastY) * 0.006));
    surface.lastX = event.clientX;
    surface.lastY = event.clientY;
    spin.value = String(Math.round((surface.azimuth * 180) / Math.PI));
    drawSurface();
  });
  const release = (event) => {
    surface.dragging = false;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  drawSurface();
}

const surfaceMount = document.getElementById("ps-mount");
if (surfaceMount) mountSurface(surfaceMount);
