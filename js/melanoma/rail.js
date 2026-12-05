/*
 * The section rail for the melanoma walkthrough.
 *
 * The page runs to about nine screens. A reader needs to know where they are
 * and how much is left, and the rail is cheaper than cutting content to make
 * the page shorter.
 *
 * Markup is in the page, so it works with JavaScript off: it degrades to a
 * plain list of in-page links. All this adds is the current-section highlight.
 */

const sections = [...document.querySelectorAll("main > section[id]")];
const links = new Map(
  [...document.querySelectorAll(".mel-rail a")].map((a) => [a.getAttribute("href").slice(1), a]),
);

if (sections.length && links.size) {
  const mark = (id) => {
    for (const [key, link] of links) {
      const here = key === id;
      link.classList.toggle("is-here", here);
      if (here) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  };

  /*
   * Whichever section covers the upper third of the viewport wins. Using
   * intersection ratios instead picks the tallest visible section, which on a
   * page with one 3,000px section and several short ones is almost always the
   * wrong answer.
   */
  const update = () => {
    const line = window.innerHeight / 3;
    let current = sections[0].id;
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= line) current = section.id;
    }
    mark(current);
  };

  let queued = false;
  window.addEventListener("scroll", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      update();
    });
  }, { passive: true });

  window.addEventListener("resize", update, { passive: true });
  update();
}
