// Regression checks for visitor-visible project and publication loading.
// Supply Playwright via NODE_PATH and optionally CHROMIUM_PATH; start a local
// server first (BASE_URL defaults to http://127.0.0.1:8765).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765';
const publishedIds = require('../data/projects-index.json').map(entry => entry.id);
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
});
after(async () => { await browser?.close(); });
async function pageFor(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  // External font, Markdown CDN and ORCID availability must not decide these tests.
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin
    ? route.continue() : route.abort());
  return page;
}
async function loadedProject(page, id) {
  await page.goto(`${base}/projects/${id}.html`);
}
test('deferred project URLs do not expose a coming-soon page', async t => {
  const page = await pageFor(t);
  await page.goto(`${base}/project-detail.html?id=noisy-grt`);
  assert.match(await page.locator('#legacy-message').innerText(), /not currently available/i);
  assert.equal((await page.request.get(`${base}/projects/noisy-grt.html`)).status(), 404);
});
test('an under-review project displays its related preprint', async t => {
  const page = await pageFor(t);
  await loadedProject(page, 'confidnet');
  await page.waitForSelector('#project-publications .pub-entry', { timeout: 2000 });
  assert.match(await page.locator('#project-publications').innerText(), /Machine metacognition improves classification/);
  assert.equal(await page.locator('#project-publications a.doi-link').getAttribute('href'), 'https://doi.org/10.31234/osf.io/jp83f_v1');
});
test('project narrative is present without a Markdown request', async t => {
  const page = await pageFor(t);
  let markdownRequests = 0;
  page.on('request', request => { if (request.url().endsWith('.md')) markdownRequests++; });
  await loadedProject(page, 'grin');
  assert.match(await page.locator('#project-content').innerText(), /Fitting a theory of perception/);
  assert.equal(markdownRequests, 0);
});
test('Research cards and project narratives remain readable without JavaScript', async t => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  t.after(() => page.close());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/research.html`);
  // Counted from the publish index, so adding a project does not mean editing
  // a magic number in here.
  assert.equal(await page.locator('.research-tile').count(), publishedIds.length);
  assert.equal(await page.locator('nav a').count(), 5);
  // The tile is a card now, so its destinations are links inside it. Both must
  // still be reachable and separately named with JavaScript off.
  assert.equal(await page.getByRole('link', { name: 'Summary of Feature perception for skin cancer identification' }).isVisible(), true);
  assert.equal(await page.getByRole('link', { name: 'Walkthrough of Feature perception for skin cancer identification' }).isVisible(), true);
  assert.equal(await page.getByRole('link', { name: 'CV', exact: true }).isVisible(), true);
  await page.goto(`${base}/projects/grin.html`);
  assert.match(await page.locator('#project-content').innerText(), /Fitting a theory of perception/);
});
test('all published project routes fit desktop and mobile screens', async t => {
  const page = await pageFor(t);
  // A walkthrough is a separate URL now, so each one needs its own entry here.
  // They are the pages most likely to throw: melanoma loads ten ES modules and
  // nine canvas widgets, and the IAT boots an R runtime in the browser. The
  // overflow assertion is the one that matters for the IAT, whose task stage is
  // a fixed-size 2x2 and has to stay inside 390px.
  const routes = publishedIds.map(id => `/projects/${id}.html`)
    .concat(['/walkthroughs/melanoma-features.html', '/walkthroughs/implicit-attitudes.html',
             // A core page rather than a walkthrough, but the same risk profile:
             // ten ES modules, five canvas widgets and live simulation on timers.
             '/decision-experiments.html']);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const route of routes) {
      const response = await page.goto(`${base}${route}`);
      assert.equal(response.status(), 200, route);
      assert.equal(await page.locator('h1').count(), 1, route);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} at ${width}px`);
    }
  }
  assert.deepEqual(errors, []);
});
test('KITH and Reader are linked from the tools page', async t => {
  const page = await pageFor(t);
  await loadedProject(page, 'confidnet');
  assert.equal(await page.locator('#project-content').getByRole('link', { name: 'Open KITH' }).getAttribute('href'), 'https://kith.murraysbennett.com');
  assert.equal(await page.locator('#project-links-container').getByRole('link', { name: 'Open KITH' }).getAttribute('href'), 'https://kith.murraysbennett.com');
  await page.goto(`${base}/tools.html`);
  const tile = page.locator('#tools-list a.research-tile[href="https://kith.murraysbennett.com"]');
  assert.equal(await tile.count(), 1);
  assert.match(await tile.innerText(), /KITH/);
  assert.equal(await page.locator('#tools-list a.research-tile').count(), 2);
  const reader = page.locator('#just-useful a.research-tile');
  assert.equal(await reader.getAttribute('href'), 'https://reader.murraysbennett.com');
  assert.match(await reader.innerText(), /Read one paragraph at a time/);
  await reader.scrollIntoViewIfNeeded();
  await reader.locator('img').evaluate(img => img.decode());
  assert.ok(await reader.locator('img').evaluate(img => img.naturalWidth > 0));
});
test('legacy project link reaches the static page', async t => {
  const page = await pageFor(t);
  await page.goto(`${base}/project-detail.html?id=grin`);
  await page.waitForURL('**/projects/grin.html');
  assert.match(await page.locator('h1').innerText(), /GRIN/);
});
test('core and project pages expose navigation, headings and sharing metadata', async t => {
  const page = await pageFor(t);
  for (const path of ['/', '/research.html', '/cv.html', '/teaching.html', '/tools.html', '/projects/confidnet.html']) {
    await page.goto(base + path);
    assert.equal(await page.locator('main').count(), 1, path);
    assert.equal(await page.locator('h1').count(), 1, path);
    assert.equal(await page.locator('link[rel=canonical]').count(), 1, path);
    assert.equal(await page.locator('meta[name=description]').count(), 1, path);
    assert.equal(await page.locator('.skip-link').count(), 1, path);
  }
  await page.goto(`${base}/index.html`);
  for (const path of ['/index.html', '/cv.html']) {
    await page.goto(base + path);
    assert.equal(await page.getByRole('link', { name: /(View|Download) CV/ }).count(), 0, path);
  }
  await page.goto(`${base}/index.html`);
  await page.locator('nav a[data-nav=home][aria-current=page]').waitFor();
  assert.equal(await page.locator('nav a[data-nav=home]').getAttribute('aria-current'), 'page');
});
test('mobile menu has a usable target and keyboard activation', async t => {
  const page = await pageFor(t);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/research.html`);
  const button = page.getByRole('button', { name: 'Toggle navigation' });
  await button.waitFor();
  const box = await button.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44);
  await button.focus();
  await page.keyboard.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
test('curated CV publications remain visible when ORCID is unavailable', async t => {
  const page = await pageFor(t);
  await page.goto(`${base}/cv.html`);
  await page.waitForSelector('#cv-under-review-pubs .pub-entry');
  assert.equal(await page.locator('#cv-under-review-pubs .pub-entry').count(), 4);
  assert.match(await page.locator('#cv-journal-pubs').innerText(), /Russell, L\., Bennett, M\. S\., & Eidels, A\. \(2026\)\. Benchmarking the benchmark/);
  assert.match(await page.locator('#cv-journal-pubs').innerText(), /Chinese Journal of Psychology, 68\(3\)/);
  assert.match(await page.locator('#cv-chapter-pubs').innerText(), /Cambridge Handbook of Judgment and Decision Making/);
});
test('the not-found page fits a narrow mobile screen', async t => {
  const page = await pageFor(t);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/404.html`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '404 page must not overflow horizontally');
  assert.equal(await page.getByRole('link', { name: 'Go to Homepage' }).getAttribute('href'), 'index.html');
});
test('ORCID maintenance information stays out of the visitor CV', async t => {
  const page = await pageFor(t);
  await page.route('https://pub.orcid.org/**', route => route.fulfill({ json: {
    group: [{ 'work-summary': [{ 'put-code': 999, title: { title: { value: 'Uncurated example work' } } }] }]
  } }));
  await page.goto(`${base}/cv.html`);
  await page.waitForSelector('#cv-journal-pubs .pub-entry');
  assert.doesNotMatch(await page.locator('body').innerText(), /publications\.json|Uncurated example work/);
});
