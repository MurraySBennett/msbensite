"""Drive the decision-experiment page in Firefox and report what breaks.

Chromium cannot launch on this machine, so `scripts/check_site.py` and the
Playwright suites behind it do not run here. This does the same job for the one
page they cannot reach, through geckodriver and the raw WebDriver protocol:
load it at a desktop and a phone width, exercise every control, and fail on a
console error, a second h1 or horizontal overflow.

Run with geckodriver on PATH:

    nix shell nixpkgs#geckodriver --command \
        python3 scripts/check_decision_page.py --shots /tmp/decision-shots
"""

import argparse
import base64
import json
import os
import pathlib
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PAGE = '/decision-experiments.html'
# Every width under test, each measured inside a frame of that width.
WIDTHS = ((1280, 900), (390, 844))
# Both themes, driven through the site's own stored preference rather than left
# to the browser. A fresh headless profile has no preference and reports
# prefers-color-scheme: light, so the page sets body.light-mode and every custom
# property resolves to its light value, while Firefox paints its own canvas from
# the system theme. The result looks dark, is styled light, and is a combination
# no reader will ever see. Setting the preference removes the ambiguity and
# checks the palette a reader actually gets.
SCHEMES = ('light', 'dark')
THEME_KEY = 'msb-dark-mode'
SECTIONS = ('question', 'holdout', 'evidence', 'stopping', 'segments', 'handover',
            'counterfactual')

# Installed after each navigation, which is the whole of what this catches and
# also its limit. A reload wipes the handlers, and plain WebDriver has no way to
# run a script before the page's own modules do, so an error thrown while the
# page is loading is invisible here. The checks that do cover load are the
# structural ones below: a canvas that never got a size, a missing section, a
# second h1. What this catches is everything the sliders, buttons and
# simulations raise afterwards, which is where the page actually does its work.
WATCH = """
  window.__problems = [];
  const note = (what) => { try { window.__problems.push(String(what)); } catch (e) {} };
  const realError = console.error;
  console.error = function (...args) { note('console.error: ' + args.join(' ')); realError.apply(console, args); };
  const realWarn = console.warn;
  console.warn = function (...args) { note('console.warn: ' + args.join(' ')); realWarn.apply(console, args); };
  window.addEventListener('error', (event) => {
    note('uncaught: ' + (event.message || event.error) + ' at ' + (event.filename || '?') + ':' + event.lineno);
  });
  window.addEventListener('unhandledrejection', (event) => {
    note('unhandled rejection: ' + (event.reason && event.reason.message ? event.reason.message : event.reason));
  });
"""


def free_port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002 - the base class names it
        pass


class Driver:
    """The handful of WebDriver calls this needs, over plain HTTP."""

    def __init__(self, base, session):
        self.base = base
        self.session = session

    def _call(self, method, path, body=None):
        url = f'{self.base}/session/{self.session}{path}'
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(url, data=data, method=method,
                                        headers={'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.loads(response.read()).get('value')
        except urllib.error.HTTPError as error:
            detail = json.loads(error.read()).get('value', {})
            raise RuntimeError(f'{path}: {detail.get("message", error)}') from None

    def go(self, url):
        self._call('POST', '/url', {'url': url})

    def script(self, source, args=None):
        return self._call('POST', '/execute/sync', {'script': source, 'args': args or []})

    def rect(self, width, height):
        self._call('POST', '/window/rect', {'width': width, 'height': height, 'x': 0, 'y': 0})

    def viewport(self):
        return self.script('return [window.innerWidth, window.innerHeight];')

    def screenshot(self, path):
        path.write_bytes(base64.b64decode(self._call('GET', '/screenshot')))

    def quit(self):
        urllib.request.urlopen(urllib.request.Request(
            f'{self.base}/session/{self.session}', method='DELETE'), timeout=30).read()


class Browser:
    """A geckodriver and a headless Firefox, at whatever size it feels like.

    This class used to fight for an exact viewport and lost. Firefox reports an
    innerWidth some way under its outerWidth and the gap is neither zero nor
    stable; the window will not grow past the headless virtual screen; and it
    will not go narrower than 500. On 2026-12-17 a request for 1280 settled at
    1444 and ignored every resize, on a quiet machine as well as a loaded one,
    and 390 pinned at the 500 floor.

    So nothing here asks for a size any more. Each width is measured inside an
    iframe instead, which see. The window is started large enough to hold the
    widest frame and is otherwise never looked at.
    """

    SCREEN = (1500, 1000)

    def __init__(self):
        self.process = None
        self.base = None
        self.driver = None
        self.screen = self.SCREEN
        self._start()

    def _start(self):
        port = free_port()
        env = dict(os.environ,
                   MOZ_HEADLESS_WIDTH=str(self.screen[0]),
                   MOZ_HEADLESS_HEIGHT=str(self.screen[1]))
        self.process = subprocess.Popen(
            ['geckodriver', '--port', str(port), '--log', 'fatal'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
        self.base = f'http://127.0.0.1:{port}'
        for _ in range(80):
            try:
                urllib.request.urlopen(f'{self.base}/status', timeout=5).read()
                break
            except Exception:
                time.sleep(0.25)
        else:
            raise SystemExit('geckodriver never came up')

        body = json.dumps({'capabilities': {'alwaysMatch': {
            'browserName': 'firefox',
            'moz:firefoxOptions': {'args': [
                '-headless',
                f'--width={self.screen[0]}',
                f'--height={self.screen[1]}',
            ]},
        }}}).encode()

        # Firefox start is the flakiest step on this machine, and it fails by
        # timing out rather than by refusing, so it gets retries rather than
        # one long wait. Under heavy load it will not start at all: check the
        # load average before reading a failure here as a fault in the page.
        last = None
        for attempt in range(4):
            try:
                request = urllib.request.Request(
                    f'{self.base}/session', data=body, method='POST',
                    headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(request, timeout=90) as response:
                    value = json.loads(response.read())['value']
                self.driver = Driver(self.base, value['sessionId'])
                return
            except Exception as error:  # noqa: BLE001 - any failure is a retry
                last = error
                time.sleep(2 + 3 * attempt)
        raise SystemExit(f'Firefox would not start after four tries. Last: {last!r}')

    def close(self):
        if self.driver is not None:
            try:
                self.driver.quit()
            except Exception:  # noqa: BLE001 - the session may already be gone
                pass
        if self.process is not None:
            self.process.terminate()
            try:
                # Wait rather than kill outright, so geckodriver can reap its
                # own Firefox. A killed driver leaves the browser behind, and
                # an orphaned headless Firefox blocks the next run.
                self.process.wait(timeout=20)
            except Exception:  # noqa: BLE001 - it had its chance
                self.process.kill()
        self.driver = None


def check_framed(driver, base, scheme, width, height, shots):
    """One width, measured inside an iframe rather than in an OS window.

    The page is driven through a host page whose only content is an iframe of
    exactly the width under test. The document inside gets a real viewport at
    that width: media queries fire, the layout reflows, and innerWidth reports
    it. The host window's own size is never asserted and never matters.

    That indirection is not fastidiousness, it is the only thing that works
    here. Driving the OS window failed in both directions and for different
    reasons. 390 is under the window manager's 500 floor, so the resize loop
    pinned at 501. 1280 came up compositor-sized at 1444 and ignored every
    resize request, on a quiet machine as well as a loaded one. Between them
    those two cost most of a day on 2026-12-17 before the frame was tried.

    What this gives up: anything that depends on the OS window rather than the
    viewport, which on this page is nothing. Screenshots are of the host window
    with the frame in its corner, so read them for layout rather than as a
    device mockup.
    """
    name = f'{width}px {scheme}'
    driver.go(base + PAGE)
    driver.script('localStorage.setItem(arguments[0], arguments[1]);', [THEME_KEY, scheme])
    driver.go(f'{base}/_frame_probe.html?w={width}&h={height}')
    time.sleep(4)

    driver.script("""
      const w = document.getElementById('dx-frame').contentWindow;
      w.__problems = [];
      const note = (x) => w.__problems.push(String(x));
      const realError = w.console.error, realWarn = w.console.warn;
      w.console.error = function (...a) { note('console.error: ' + a.join(' ')); realError.apply(w.console, a); };
      w.console.warn = function (...a) { note('console.warn: ' + a.join(' ')); realWarn.apply(w.console, a); };
      w.addEventListener('error', (e) => note('uncaught: ' + (e.message || e.error)));
      w.addEventListener('unhandledrejection', (e) => note('unhandled rejection: ' + e.reason));
    """)

    failures = []
    info = driver.script("""
      const w = document.getElementById('dx-frame').contentWindow, d = w.document;
      const body = w.getComputedStyle(d.body);
      return {
        inner: w.innerWidth,
        scrollWidth: d.documentElement.scrollWidth,
        h1: d.querySelectorAll('h1').length,
        canvases: [...d.querySelectorAll('#main-content canvas')].map(
          (c) => ({ id: c.id, w: c.width, h: c.height,
                    labelled: !!c.getAttribute('aria-label'), role: c.getAttribute('role') })),
        sections: [...d.querySelectorAll('main section')].map((s) => s.id),
        bodyClass: d.body.className,
        ink: body.getPropertyValue('--dx-ink').trim(),
      };
    """)

    if info['inner'] != width:
        failures.append(f"{name}: the frame reported {info['inner']}, not {width}")
    if info['scrollWidth'] > info['inner']:
        failures.append(f"{name}: horizontal overflow, {info['scrollWidth']} of {info['inner']}")
        failures += [f'{name}: overflowing element {el}' for el in driver.script("""
          const d = document.getElementById('dx-frame').contentWindow.document;
          return [...d.querySelectorAll('*')]
            .filter((el) => el.getBoundingClientRect().right > arguments[0] + 1)
            .slice(0, 6)
            .map((el) => el.tagName + (el.id ? '#' + el.id : ''));
        """, [width])]
    if info['h1'] != 1:
        failures.append(f"{name}: {info['h1']} h1 elements")
    for canvas in info['canvases']:
        if canvas['w'] == 0 or canvas['h'] == 0:
            failures.append(f"{name}: canvas {canvas['id']} never got a size")
        if not canvas['labelled'] or canvas['role'] != 'img':
            failures.append(f"{name}: canvas {canvas['id']} is missing its role or label")
    for section in SECTIONS:
        if section not in info['sections']:
            failures.append(f'{name}: section {section} is missing')
    wanted = 'light-mode' if scheme == 'light' else 'dark-mode'
    if wanted not in info['bodyClass']:
        failures.append(f"{name}: body is {info['bodyClass']!r}, expected {wanted}")

    swept = driver.script("""
      const w = document.getElementById('dx-frame').contentWindow, d = w.document;
      let sliders = 0, clicks = 0;
      for (const el of d.querySelectorAll('#main-content input[type=range]')) {
        const lo = Number(el.min), hi = Number(el.max);
        for (const v of [lo, (lo + hi) / 2, hi]) {
          el.value = String(v);
          el.dispatchEvent(new w.Event('input', { bubbles: true }));
        }
        sliders += 1;
      }
      for (const el of d.querySelectorAll('#main-content button, #main-content input[type=checkbox]')) {
        if (!el.disabled) { el.click(); clicks += 1; }
      }
      return [sliders, clicks];
    """)
    time.sleep(3)
    after = driver.script("""
      const w = document.getElementById('dx-frame').contentWindow;
      return [w.document.documentElement.scrollWidth, w.innerWidth, w.__problems.slice()];
    """)
    if after[0] > after[1]:
        failures.append(f'{name}: overflow after driving controls, {after[0]} of {after[1]}')
    failures += [f'{name}: {p}' for p in after[2]]

    print(f"{name}: viewport {info['inner']}x{height}, {len(info['canvases'])} canvases, "
          f"h1 count {info['h1']}, scrollWidth {info['scrollWidth']} of {info['inner']}, "
          f"{info['bodyClass']} with ink {info['ink']}")
    print(f'{name}: swept {swept[0]} sliders at three positions each, '
          f'clicked {swept[1]} buttons and checkboxes')

    driver.screenshot(shots / f'{width}-{scheme}-top.png')
    for section in SECTIONS:
        driver.script("""
          const w = document.getElementById('dx-frame').contentWindow;
          const el = w.document.getElementById(arguments[0]);
          if (el) el.scrollIntoView({ block: 'start', behavior: 'instant' });
        """, [section])
        time.sleep(1.5)
        driver.screenshot(shots / f'{width}-{scheme}-{section}.png')
    return failures


def write_probe(root):
    """The host page for every pass, sized from its own query string."""
    page = root / '_frame_probe.html'
    page.write_text(
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<title>frame probe</title>'
        '<style>html,body{margin:0;padding:0}iframe{border:0;display:block}</style>'
        '</head><body><iframe id="dx-frame"></iframe><script>'
        'const q=new URLSearchParams(location.search);'
        'const f=document.getElementById("dx-frame");'
        'f.style.width=(q.get("w")||"390")+"px";'
        'f.style.height=(q.get("h")||"844")+"px";'
        f'f.src={PAGE!r};'
        '</script></body></html>')
    return page


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--shots', default='/tmp/decision-shots')
    parser.add_argument('--root', default='dist')
    args = parser.parse_args()

    root = pathlib.Path(args.root).resolve()
    if not (root / PAGE.lstrip('/')).is_file():
        raise SystemExit(f'build first: {root}{PAGE} is missing')
    shots = pathlib.Path(args.shots)
    shots.mkdir(parents=True, exist_ok=True)

    port = free_port()
    server = ThreadingHTTPServer(('127.0.0.1', port), partial(Quiet, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{port}'
    probe = write_probe(root)

    failures = []
    browser = None
    try:
        # One browser for every pass now. The old code used one per width to
        # sidestep a session that dropped its connection partway through, and
        # that was itself a symptom of the resize fight. Nothing resizes here.
        browser = Browser()
        for width, height in WIDTHS:
            for scheme in SCHEMES:
                failures += check_framed(browser.driver, base, scheme, width, height, shots)
    finally:
        if browser is not None:
            browser.close()
        server.shutdown()
        probe.unlink(missing_ok=True)

    if failures:
        print('\nFAILURES')
        for failure in failures:
            print(f'  - {failure}')
        return 1
    print(f'\nNo problems. Screenshots in {shots}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
