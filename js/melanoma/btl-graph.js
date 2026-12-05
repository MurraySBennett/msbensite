/*
 * Section 2a of the melanoma perception walkthrough, second widget: why the
 * comparisons form a graph, and why that graph does not have to be complete.
 *
 * The question this answers is the one people ask as soon as they hear the
 * method. Ten thousand images means just under fifty million possible pairs.
 * Nobody ran fifty million trials, so how can any image be placed against any
 * other?
 *
 * Because the model does not need direct evidence for every pair. It needs the
 * comparisons to form one connected graph. If A beat B and B beat C, C's
 * position relative to A is pinned even though nobody ever saw them together.
 * The strengths are fitted jointly, so evidence travels along the edges.
 *
 * This widget makes that literal: seven lesions as nodes, comparisons arriving
 * as edges, the separate islands merging, and then a path traced between two
 * images that were never compared.
 *
 * The lesions are real and so are their published asymmetry strengths, which
 * decide who wins each comparison through the fitted model. Which pairs come up
 * is random, as it was in the study.
 */

const GRAPH_ROOT = "/assets/images/demos/mel-features/";

/* [isic id, published asymmetry strength on the log scale] */
const NODES = [
  ["ISIC_0000306", -1.239],
  ["ISIC_0047008", -0.619],
  ["ISIC_0014925", -0.132],
  ["ISIC_0009939", 0.051],
  ["ISIC_0011127", 0.303],
  ["ISIC_0010874", 0.758],
  ["ISIC_0011697", 1.229],
];

const N = NODES.length;
const SIZE = 460;
const RADIUS = 160;
const NODE_R = 26;

let graph = null;

const nodeAt = (i) => {
  const angle = (i / N) * Math.PI * 2 - Math.PI / 2;
  return {
    x: SIZE / 2 + Math.cos(angle) * RADIUS,
    y: SIZE / 2 + Math.sin(angle) * RADIUS,
  };
};

// ---------------------------------------------------------------------------
// Connectivity
// ---------------------------------------------------------------------------

/* Which island each node belongs to, by flood fill over the edges so far. */
function components(edges) {
  const label = new Array(N).fill(-1);
  const neighbours = Array.from({ length: N }, () => []);
  for (const [a, b] of edges) {
    neighbours[a].push(b);
    neighbours[b].push(a);
  }
  let next = 0;
  for (let start = 0; start < N; start++) {
    if (label[start] !== -1) continue;
    const stack = [start];
    label[start] = next;
    while (stack.length) {
      const here = stack.pop();
      for (const there of neighbours[here]) {
        if (label[there] === -1) {
          label[there] = next;
          stack.push(there);
        }
      }
    }
    next += 1;
  }
  return { label, count: next, neighbours };
}

/* Shortest chain of comparisons linking two images, or null if none exists. */
function pathBetween(neighbours, from, to) {
  const previous = new Array(N).fill(-1);
  const seen = new Array(N).fill(false);
  const queue = [from];
  seen[from] = true;
  while (queue.length) {
    const here = queue.shift();
    if (here === to) break;
    for (const there of neighbours[here]) {
      if (seen[there]) continue;
      seen[there] = true;
      previous[there] = here;
      queue.push(there);
    }
  }
  if (!seen[to]) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(previous[path[0]]);
  return path;
}

/* A pair that is joined through the graph but was never compared directly. */
function findIndirectPair(edges, neighbours) {
  const direct = new Set(edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
  let best = null;
  for (let a = 0; a < N; a++) {
    for (let b = a + 1; b < N; b++) {
      if (direct.has(`${a}-${b}`)) continue;
      const path = pathBetween(neighbours, a, b);
      if (path && (!best || path.length > best.length)) best = path;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function graphMarkup() {
  const defs = NODES.map((_, i) => {
    const at = nodeAt(i);
    return `<clipPath id="gr-clip-${i}"><circle cx="${at.x}" cy="${at.y}" r="${NODE_R}" /></clipPath>`;
  }).join("");

  const images = NODES.map(([id], i) => {
    const at = nodeAt(i);
    return `<image href="${GRAPH_ROOT}${id}.jpg" x="${at.x - NODE_R}" y="${at.y - NODE_R}"
             width="${NODE_R * 2}" height="${NODE_R * 2}" preserveAspectRatio="xMidYMid slice"
             clip-path="url(#gr-clip-${i})" />
            <circle class="gr-ring" id="gr-ring-${i}" cx="${at.x}" cy="${at.y}" r="${NODE_R}" />`;
  }).join("");

  return `
    <div class="gr-widget">
      <svg class="gr-svg" viewBox="0 0 ${SIZE} ${SIZE}" role="img"
           aria-label="Seven lesions joined by the comparisons made between them">
        <defs>${defs}</defs>
        <g id="gr-edges"></g>
        <g id="gr-path"></g>
        ${images}
      </svg>
      <p class="gr-readout" id="gr-readout"></p>
      <div class="gr-controls">
        <button type="button" class="gr-btn" id="gr-step">Compare a pair</button>
        <button type="button" class="gr-btn gr-btn-quiet" id="gr-auto">Keep going</button>
        <button type="button" class="gr-btn gr-btn-quiet" id="gr-reset">Reset</button>
      </div>
    </div>`;
}

function drawGraph() {
  const { edges, highlight } = graph;
  const { label, count, neighbours } = components(edges);

  document.getElementById("gr-edges").innerHTML = edges.map(([a, b]) => {
    const from = nodeAt(a);
    const to = nodeAt(b);
    return `<line class="gr-edge" x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" />`;
  }).join("");

  document.getElementById("gr-path").innerHTML = !highlight ? "" :
    highlight.slice(1).map((node, i) => {
      const from = nodeAt(highlight[i]);
      const to = nodeAt(node);
      return `<line class="gr-edge-lit" x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" />`;
    }).join("");

  for (let i = 0; i < N; i++) {
    const ring = document.getElementById(`gr-ring-${i}`);
    ring.setAttribute("class", "gr-ring" +
      (count === 1 ? " gr-ring-joined" : "") +
      (highlight && (highlight[0] === i || highlight[highlight.length - 1] === i) ? " gr-ring-lit" : ""));
    ring.style.setProperty("--island", String(label[i]));
  }

  const readout = document.getElementById("gr-readout");
  if (highlight) {
    readout.innerHTML =
      "The two ringed lesions were <strong>never compared</strong>. The model still " +
      `places them against each other, through this chain of ${highlight.length - 1} ` +
      "comparisons.";
  } else if (count === 1) {
    readout.innerHTML =
      `<strong>One connected graph</strong> after ${edges.length} comparisons. ` +
      "Every image can now be placed against every other.";
  } else {
    readout.innerHTML =
      `${edges.length} comparison${edges.length === 1 ? "" : "s"}, and the images still ` +
      `sit in <strong>${count} separate groups</strong>. Images in different groups cannot ` +
      "be put on the same scale yet.";
  }

  return { count, neighbours };
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

function stepGraph() {
  if (graph.edges.length >= 16) return false;

  let a = Math.floor(Math.random() * N);
  let b = Math.floor(Math.random() * N);
  while (b === a) b = Math.floor(Math.random() * N);

  // Who wins decides where the images land on the scale. It has no bearing on
  // connectivity, which is this widget's whole subject, so only the pairing is
  // recorded here.
  const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
  if (!graph.seen.has(key)) {
    graph.seen.add(key);
    graph.edges.push([a, b]);
  }

  const { count, neighbours } = drawGraph();
  if (count === 1 && !graph.highlight) {
    graph.settled = true;
    window.setTimeout(() => {
      if (!graph || !graph.settled) return;
      graph.highlight = findIndirectPair(graph.edges, neighbours);
      drawGraph();
    }, 900);
    return false;
  }
  return count > 1;
}

function resetGraph() {
  graph.edges = [];
  graph.seen = new Set();
  graph.highlight = null;
  graph.settled = false;
  if (graph.timer) {
    clearInterval(graph.timer);
    graph.timer = null;
    document.getElementById("gr-auto").textContent = "Keep going";
  }
  drawGraph();
}

function mountGraph(mount) {
  mount.innerHTML = graphMarkup();
  graph = { edges: [], seen: new Set(), highlight: null, settled: false, timer: null };

  document.getElementById("gr-step").addEventListener("click", () => stepGraph());
  document.getElementById("gr-reset").addEventListener("click", resetGraph);
  document.getElementById("gr-auto").addEventListener("click", () => {
    const button = document.getElementById("gr-auto");
    if (graph.timer) {
      clearInterval(graph.timer);
      graph.timer = null;
      button.textContent = "Keep going";
      return;
    }
    button.textContent = "Pause";
    graph.timer = setInterval(() => {
      if (!stepGraph()) {
        clearInterval(graph.timer);
        graph.timer = null;
        button.textContent = "Keep going";
      }
    }, 650);
  });

  drawGraph();
}

const graphMount = document.getElementById("gr-mount");
if (graphMount) mountGraph(graphMount);
