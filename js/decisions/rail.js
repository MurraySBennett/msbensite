/*
 * The section rail for the decision-experiment walkthrough.
 *
 * Same job as the melanoma page's rail and the same reasoning. The page runs to
 * several screens and a reader needs to know where they are. The markup is in
 * the page, so with JavaScript off it degrades to a plain list of in-page
 * links. All this adds is the current-section highlight.
 */

const sections = [...document.querySelectorAll('main > section[id]')];
const links = new Map(
  [...document.querySelectorAll('.dx-rail a')].map((a) => [a.getAttribute('href').slice(1), a]),
);

if (sections.length && links.size) {
  const mark = (id) => {
    for (const [key, link] of links) link.classList.toggle('is-here', key === id);
  };

  const update = () => {
    // The section whose top has most recently passed a line a third of the way
    // down the viewport, which is where a reader's attention actually sits.
    const line = window.innerHeight / 3;
    let current = sections[0].id;
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= line) current = section.id;
    }
    mark(current);
  };

  let queued = false;
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      update();
    });
  }, { passive: true });

  window.addEventListener('resize', update, { passive: true });
  update();
}
