/*
 * Section 1 of the melanoma perception walkthrough: the problem, in two
 * questions.
 *
 * Which of these two lesions is more asymmetrical takes a moment. How much
 * more is guesswork. That gap is the whole reason the project exists, and it
 * is easier to feel than to be told.
 *
 * The answer comes from the study's own asymmetry scale. Those estimates are
 * ratio scale, so the ratio between two images is meaningful: an image at
 * twice another's strength is read as twice as asymmetrical. Working on the
 * log scale the estimates are stored on, that ratio is exp(a - b).
 *
 * Numbers are the published values in
 * melanoma-identification/pwc/data/estimates/btl_cv_data.csv, column pi_sym,
 * from 41,750 comparisons over 10,000 images. Percentiles are that image's
 * rank among all 9,995 scored images.
 *
 * Images are CC-0 or CC-BY only, per
 * assets/images/demos/mel-features/manifest.json.
 */

const HOOK_ROOT = "/assets/images/demos/mel-features/";

/*
 * [id, published asymmetry strength (log scale), percentile among all images]
 * Each pair is ordered so that `b` is the more asymmetrical of the two.
 */
const PAIRS = [
  {
    a: { id: "ISIC_0009939", strength: 0.051, percentile: 54 },
    b: { id: "ISIC_0011697", strength: 1.229, percentile: 97 },
  },
  {
    a: { id: "ISIC_0046458", strength: -0.713, percentile: 15 },
    b: { id: "ISIC_0010874", strength: 0.758, percentile: 86 },
  },
  {
    a: { id: "ISIC_0009939", strength: 0.051, percentile: 54 },
    b: { id: "ISIC_0010874", strength: 0.758, percentile: 86 },
  },
];

const MIN_GUESS = 1;
const MAX_GUESS = 8;

let hook = null;

const ratioOf = (pair) => Math.exp(pair.b.strength - pair.a.strength);

function hookMarkup() {
  return `
    <div class="hook-widget">
      <p class="hook-ask" id="hook-ask">
        Which of these has the more asymmetrical shape?
      </p>

      <div class="hook-pair">
        <button type="button" class="hook-choice" id="hook-choice-a">
          <img id="hook-img-a" alt="The first lesion" />
          <span class="hook-tag" id="hook-tag-a"></span>
        </button>
        <button type="button" class="hook-choice" id="hook-choice-b">
          <img id="hook-img-b" alt="The second lesion" />
          <span class="hook-tag" id="hook-tag-b"></span>
        </button>
      </div>

      <div class="hook-step-two" id="hook-step-two" hidden>
        <label class="hook-guess-label" for="hook-guess">
          Now the harder one. <strong>How much</strong> more asymmetrical?
        </label>
        <input type="range" id="hook-guess" class="hook-guess"
               min="${MIN_GUESS}" max="${MAX_GUESS}" step="0.1" value="2" />
        <p class="hook-guess-value">
          Your answer: <strong id="hook-guess-value">2.0&times;</strong>
        </p>
        <button type="button" class="hook-reveal" id="hook-reveal">Check it</button>
      </div>

      <div class="hook-answer" id="hook-answer" hidden>
        <div class="hook-scale">
          <span class="hook-scale-mark hook-scale-you" id="hook-mark-you"></span>
          <span class="hook-scale-mark hook-scale-them" id="hook-mark-them"></span>
        </div>
        <p class="hook-scale-ends"><span>1&times;</span><span>${MAX_GUESS}&times;</span></p>
        <p class="hook-key">
          <span class="hook-key-you">your answer</span>
          <span class="hook-key-them">the measurement</span>
        </p>
        <p class="hook-verdict" id="hook-verdict"></p>
        <button type="button" class="hook-next" id="hook-next">Another pair</button>
      </div>
    </div>`;
}

function showPair() {
  const pair = PAIRS[hook.index];
  hook.answered = false;

  hook.els.imgA.src = HOOK_ROOT + pair.a.id + ".jpg";
  hook.els.imgB.src = HOOK_ROOT + pair.b.id + ".jpg";
  hook.els.ask.textContent = "Which of these has the more asymmetrical shape?";
  hook.els.tagA.textContent = "";
  hook.els.tagB.textContent = "";
  hook.els.choiceA.classList.remove("hook-picked", "hook-settled");
  hook.els.choiceB.classList.remove("hook-picked", "hook-settled");
  hook.els.stepTwo.hidden = true;
  hook.els.answer.hidden = true;
  hook.els.guess.value = "2";
  hook.els.guessValue.textContent = "2.0×";
}

function choose(side) {
  if (hook.answered) return;
  hook.answered = true;
  const pair = PAIRS[hook.index];

  hook.els.choiceA.classList.add("hook-settled");
  hook.els.choiceB.classList.add("hook-settled");
  (side === "a" ? hook.els.choiceA : hook.els.choiceB).classList.add("hook-picked");

  hook.els.tagA.textContent = `${pair.a.percentile}th percentile`;
  hook.els.tagB.textContent = `${pair.b.percentile}th percentile`;

  hook.els.ask.innerHTML = side === "b"
    ? "That matches the study's scale, and it took you no time at all."
    : "The study's scale puts the other one higher, though it is a close call by eye.";

  hook.els.stepTwo.hidden = false;
}

function reveal() {
  const pair = PAIRS[hook.index];
  const truth = ratioOf(pair);
  const guess = Number(hook.els.guess.value);

  const position = (value) =>
    ((Math.min(MAX_GUESS, value) - MIN_GUESS) / (MAX_GUESS - MIN_GUESS)) * 100;
  hook.els.markYou.style.left = `${position(guess)}%`;
  hook.els.markThem.style.left = `${position(truth)}%`;

  const close = Math.abs(guess - truth) < 0.5 ? "Close, as it happens." : "";

  hook.els.verdict.innerHTML =
    `The study's measurements put them <strong>${truth.toFixed(1)}&times;</strong> apart. ` +
    `You said <em>${guess.toFixed(1)}&times;</em>. ${close} ` +
    "Nothing in the picture tells you what that gap is worth.";

  hook.els.answer.hidden = false;
}

function mountHook(mount) {
  mount.innerHTML = hookMarkup();

  hook = {
    index: 0,
    answered: false,
    els: {
      ask: document.getElementById("hook-ask"),
      choiceA: document.getElementById("hook-choice-a"),
      choiceB: document.getElementById("hook-choice-b"),
      imgA: document.getElementById("hook-img-a"),
      imgB: document.getElementById("hook-img-b"),
      tagA: document.getElementById("hook-tag-a"),
      tagB: document.getElementById("hook-tag-b"),
      stepTwo: document.getElementById("hook-step-two"),
      guess: document.getElementById("hook-guess"),
      guessValue: document.getElementById("hook-guess-value"),
      answer: document.getElementById("hook-answer"),
      markYou: document.getElementById("hook-mark-you"),
      markThem: document.getElementById("hook-mark-them"),
      verdict: document.getElementById("hook-verdict"),
    },
  };

  hook.els.choiceA.addEventListener("click", () => choose("a"));
  hook.els.choiceB.addEventListener("click", () => choose("b"));
  hook.els.guess.addEventListener("input", () => {
    hook.els.guessValue.textContent = `${Number(hook.els.guess.value).toFixed(1)}×`;
  });
  document.getElementById("hook-reveal").addEventListener("click", reveal);
  document.getElementById("hook-next").addEventListener("click", () => {
    hook.index = (hook.index + 1) % PAIRS.length;
    showPair();
  });

  showPair();
}

const hookMount = document.getElementById("hook-mount");
if (hookMount) mountHook(hookMount);
