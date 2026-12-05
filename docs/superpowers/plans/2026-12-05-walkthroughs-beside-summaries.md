# Walkthroughs Beside Summaries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each deep walkthrough its own URL beside the project summary it belongs to, and let a research tile offer both.

**Architecture:** `CUSTOM_PROJECT_PAGES` currently publishes the melanoma walkthrough *at* `/projects/melanoma-features.html`, which costs the project its summary. Rename the mechanism to `WALKTHROUGH_PAGES` and publish to `/walkthroughs/<id>.html` instead, returning `/projects/<id>.html` to the ordinary Markdown render. The dict stays the single source of truth: `render_tile` and `render_project` both consult it, so no `meta.json` records a walkthrough path that could drift.

**Tech Stack:** Python 3 (`scripts/build_site.py`), plain HTML/CSS, `unittest` for the build, Playwright via `node --test` for the pages.

**Spec:** No separate spec document. The decision was taken in session on 2026-12-05; its requirements are copied into Global Constraints below.

## Global Constraints

- A project keeps exactly one project URL, `/projects/<id>.html`. A walkthrough is a second, separate URL, `/walkthroughs/<id>.html` — not a second project URL.
- `WALKTHROUGH_PAGES` in `scripts/build_site.py` is the only place a walkthrough's source file is named. Nothing in `data/` repeats it.
- Nav stays at five items. `tests/core-pages.cjs` asserts `nav a` count `5` and `.research-tile` count `7`; both numbers stay.
- **`tests/core-pages.cjs` cannot run on this machine.** `scripts/check_site.py` serves `dist` and runs it, and `npm test` ends with that script, so `npm test` already fails here at `chromium.launch` — a pre-existing environment fault, not something this work introduces. Update the file so it stays truthful, but do not treat it as a gate. The gates are `test_build_site.py`, `npm run test:infra`, `npm run test:demos`, and a Firefox screenshot via `/tmp/shot.py`.
- Only `melanoma-features` has a walkthrough. `implicit-attitudes` is not in `data/projects-index.json` and its source repo's `LICENSE` forbids publishing its face photographs, so it gets no tile and no walkthrough in this work.
- Australian/British spelling, consistent with the rest of the site.
- The melanoma summary is restored verbatim from `git show 0430a05^:data/projects/melanoma-features/content.md`. No new summary prose is written.

## Review Focus

- A project with no walkthrough must render one tile action and no empty actions container — six of the seven tiles are in this case.
- Two tiles' actions would otherwise both be named "Summary"; each action needs a distinguishable accessible name, following the `.visually-hidden` pattern already used in `tools.html:65`.
- `/projects/melanoma-features.html` is already in the published sitemap. After this change it must still resolve, now to the summary, so no previously public URL 404s.
- The sitemap must list the walkthrough once and the project once; `tests/test_build_site.py:111` currently asserts `sitemap.count('melanoma') == 1` and will need to express the new intent rather than be relaxed.
- `validate()` resolves every site-relative `href` against the output root (`build_site.py:227`), so a wrong walkthrough path fails the build rather than shipping — the walkthrough link must be exercised by a build test, not only by eye.

---

### Task 1: Route walkthroughs to their own URL

**Files:**
- Modify: `scripts/build_site.py:25-30` (the `CUSTOM_PROJECT_PAGES` block), `scripts/build_site.py:355-380` (the project build loop and sitemap)
- Restore: `data/projects/melanoma-features/content.md`
- Test: `tests/test_build_site.py:96-111`

**Interfaces:**
- Produces: `WALKTHROUGH_PAGES: dict[str, str]` mapping project id to a source filename, replacing `CUSTOM_PROJECT_PAGES`. Tasks 2 and 3 both read it.
- Produces: output path `/walkthroughs/<id>.html` for every key.

- [ ] **Step 1: Restore the summary content**

```bash
git show 0430a05^:data/projects/melanoma-features/content.md > data/projects/melanoma-features/content.md
```

- [ ] **Step 2: Rewrite the failing test**

Replace `test_custom_project_page_replaces_the_templated_one` with `test_walkthrough_publishes_beside_its_project_summary`, asserting against one build:

```python
project = (out / 'projects/melanoma-features.html').read_text()
walkthrough = (out / 'walkthroughs/melanoma-features.html').read_text()
self.assertIn('Measuring what an image looks like', project)
self.assertNotIn('id="btl-scale-mount"', project)
self.assertIn('id="btl-scale-mount"', walkthrough)
self.assertIn('rel="canonical" href="https://murraysbennett.com/walkthroughs/melanoma-features.html"', walkthrough)
self.assertIn('nav-links', walkthrough)
self.assertFalse((out / 'melanoma-perception.html').exists())
sitemap = (out / 'sitemap.xml').read_text()
self.assertEqual(sitemap.count('/projects/melanoma-features.html'), 1)
self.assertEqual(sitemap.count('/walkthroughs/melanoma-features.html'), 1)
```

- [ ] **Step 3: Run it to confirm it fails**

Run: `.venv/bin/python -m unittest tests.test_build_site -k walkthrough -v`
Expected: FAIL — `walkthroughs/melanoma-features.html` does not exist.

- [ ] **Step 4: Rename the constant and move the write**

In `scripts/build_site.py`, rename `CUSTOM_PROJECT_PAGES` to `WALKTHROUGH_PAGES` and update its comment: a walkthrough is a second page for a project, not a replacement for its summary. In the project loop, remove the `custom` branch so every project renders from its template, then add a separate loop over `WALKTHROUGH_PAGES` writing to `output / 'walkthroughs' / f'{id}.html'`. Keep the three marker checks and `insert_metadata`, passing the canonical path `/walkthroughs/<id>.html`.

- [ ] **Step 5: Add walkthrough URLs to the sitemap**

Extend the sitemap comprehension with `[f'/walkthroughs/{pid}.html' for pid in WALKTHROUGH_PAGES]`.

- [ ] **Step 6: Run the build tests**

Run: `.venv/bin/python -m unittest discover -s tests -p 'test_build_site.py'`
Expected: PASS, 9 tests.

- [ ] **Step 7: Commit**

```bash
git add scripts/build_site.py tests/test_build_site.py data/projects/melanoma-features/content.md
git commit -m "build: publish walkthroughs at their own URL beside the project summary"
```

---

### Task 2: Research tiles offer summary and walkthrough

**Files:**
- Modify: `scripts/build_site.py:131-143` (`render_tile`), `css/style.css:357-380` and `:1623-1652`
- Test: `tests/test_build_site.py`, `tests/core-pages.cjs:46-56`

**Interfaces:**
- Consumes: `WALKTHROUGH_PAGES` from Task 1.
- Produces: tile markup rooted at `<article class="research-tile">` containing `<div class="tile-actions">` with one or two `<a class="tile-action">`.

- [ ] **Step 1: Write the failing test**

In `tests/test_build_site.py`:

```python
def test_tiles_link_to_a_walkthrough_only_where_one_exists(self):
    research = (out / 'research.html').read_text()
    self.assertIn('href="/walkthroughs/melanoma-features.html" class="tile-action', research)
    self.assertEqual(research.count('class="tile-action'), 8)  # 7 summaries + 1 walkthrough
    self.assertNotIn('<a href="/projects/grin.html" class="research-tile"', research)
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `.venv/bin/python -m unittest tests.test_build_site -k tiles -v`
Expected: FAIL — tiles are still a single wrapping anchor.

- [ ] **Step 3: Rewrite `render_tile(meta, size=None) -> str`**

Root the tile in `<article class="research-tile">`. Keep the image, `.tile-header` and summary exactly as they are. Append `<div class="tile-actions">` holding a Summary action always and a Walkthrough action when `meta['id'] in WALKTHROUGH_PAGES`. Each action carries a hidden project name so its accessible name is unique:

```python
f'<a href="/projects/{project_id}.html" class="tile-action">Summary'
f'<span class="visually-hidden"> of {esc(meta["title"])}</span></a>'
```

- [ ] **Step 4: Style the card and its actions**

In `css/style.css`, move the hover lift from the removed anchor onto `.research-tile`, which keeps its existing padding, radius and shadow. Add `.tile-actions` as a flex row with a gap, and `.tile-action` styled on the existing `.tile-link` rule at `:1645`. Add the dark-mode rules beside the existing `.research-tile` ones at `:2485`.

- [ ] **Step 5: Update the browser assertions**

In `tests/core-pages.cjs`, keep the `.research-tile` count at 7 and the `nav a` count at 5. The test at `:46` navigates with JavaScript disabled, so add an assertion there that the melanoma tile exposes both actions by accessible name — that is the check that the card still works without JS now that it is no longer one anchor. This file does not run here; see Global Constraints.

- [ ] **Step 6: Run the gates**

Run: `.venv/bin/python -m unittest discover -s tests -p 'test_build_site.py' && npm run test:infra && npm run test:demos`
Expected: PASS, 9 build tests and 88 demo tests. Do not run bare `npm test`; it ends in `check_site.py`, which cannot launch Chromium here.

- [ ] **Step 7: Commit**

```bash
git add scripts/build_site.py css/style.css tests/
git commit -m "content: give research tiles separate summary and walkthrough actions"
```

---

### Task 3: Cross-link the summary and the walkthrough

**Files:**
- Modify: `scripts/build_site.py:178-193` (`render_project` link list), `melanoma-perception.html:571`
- Test: `tests/test_build_site.py`

**Interfaces:**
- Consumes: `WALKTHROUGH_PAGES` from Task 1.

- [ ] **Step 1: Write the failing test**

```python
def test_summary_offers_the_walkthrough_and_the_walkthrough_returns(self):
    project = (out / 'projects/melanoma-features.html').read_text()
    walkthrough = (out / 'walkthroughs/melanoma-features.html').read_text()
    self.assertIn('href="/walkthroughs/melanoma-features.html" class="button"', project)
    self.assertIn('href="/projects/melanoma-features.html"', walkthrough)
    self.assertNotIn('/walkthroughs/', (out / 'projects/grin.html').read_text())
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `.venv/bin/python -m unittest tests.test_build_site -k offers -v`
Expected: FAIL — no walkthrough button on the summary.

- [ ] **Step 3: Prepend the walkthrough button in `render_project`**

Before the `LINK_ORDER` loop, if `meta['id'] in WALKTHROUGH_PAGES`, push `<a href="/walkthroughs/<id>.html" class="button">Read the walkthrough</a>` onto `links` so it leads the row. Derive the href from the dict; do not read it from `meta['links']`.

- [ ] **Step 4: Repoint the walkthrough's back-link**

In `melanoma-perception.html:571`, replace `<a href="/research.html">Back to Research</a>` with a link to `/projects/melanoma-features.html` reading `Back to the project summary`.

- [ ] **Step 5: Run the build tests and rebuild**

Run: `.venv/bin/python -m unittest discover -s tests -p 'test_build_site.py' && .venv/bin/python -m scripts.build_site --output dist`
Expected: PASS, then `Built dist`. `validate()` passing is what proves both new links resolve.

- [ ] **Step 6: Render both pages and check them**

Run: `python3 /tmp/shot.py http://localhost:8412/projects/melanoma-features.html /tmp/summary.png 1280 1400 4` and the same for `/walkthroughs/melanoma-features.html` and `/research.html`, serving `dist` on 8412. Confirm the tile actions sit inside the card, the summary carries the walkthrough button, and nothing overflows at 390.

- [ ] **Step 7: Commit**

```bash
git add scripts/build_site.py melanoma-perception.html tests/test_build_site.py
git commit -m "content: cross-link the melanoma summary and its walkthrough"
```

---

## Follow-up, not in this plan

- The melanoma tile thumbnail is still a screenshot of the old demo (open task in `WORK.md`).
- `implicit-attitudes` gains a tile and a walkthrough only once its face-photograph provenance is settled; the routing built here will take it without further change.
