import json
import shutil
import tempfile
import unittest
from pathlib import Path

from scripts.build_site import build, validate, image_size, WALKTHROUGH_PAGES


ROOT = Path(__file__).resolve().parents[1]
IDS = [entry['id'] for entry in json.loads((ROOT / 'data/projects-index.json').read_text())]


class BuildSiteTests(unittest.TestCase):
    def test_build_rejects_output_containing_source(self):
        with self.assertRaisesRegex(ValueError, 'unsafe build output'):
            build(ROOT, ROOT.parent)

    def test_build_rejects_existing_nonstandard_output(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaisesRegex(ValueError, 'existing nonstandard'):
                build(ROOT, Path(temp))

    def test_publish_artifact_has_only_selected_projects_and_static_content(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            self.assertEqual(sorted(p.stem for p in (out / 'projects').glob('*.html')), sorted(IDS))
            research = (out / 'research.html').read_text()
            for project_id in IDS:
                self.assertIn(f'/projects/{project_id}.html', research)
                self.assertIn('<h1', (out / 'projects' / f'{project_id}.html').read_text())
            self.assertIn('Fitting a theory of perception', (out / 'projects/grin.html').read_text())
            self.assertIn('status-badge status-review', (out / 'projects/confidnet.html').read_text())
            kith = (out / 'projects/confidnet.html').read_text()
            self.assertIn('<a href="https://kith.murraysbennett.com" class="button" target="_blank" rel="noopener noreferrer">Open KITH</a>', kith)
            self.assertIn('<a href="https://kith.murraysbennett.com">Open KITH</a>', kith)
            self.assertIn('href="https://kith.murraysbennett.com"', (out / 'tools.html').read_text())
            self.assertTrue((out / 'assets/images/project-icons/kith-familiarity-map.webp').exists())
            self.assertTrue((out / 'assets/images/project-icons/grin-space-plot.webp').exists())
            self.assertIn('kith-familiarity-map.webp" alt="KITH final step: training images mapped, with two new images placed and scored" width="1150" height="420"', research)
            self.assertIn('status-badge status-review', research)
            self.assertNotIn('Loading projects', research)
            self.assertFalse((out / 'data/projects').exists())
            self.assertFalse((out / 'assets/images/_aseprite-sources').exists())
            self.assertTrue((out / 'assets/documents/MurrayBennettCV.pdf').exists())

    def test_only_reviewed_experiment_demos_are_published(self):
        """Publishing a demo is a deliberate act, not a side effect.

        Each of these four has a fidelity diff in docs/demos/ and a suite in
        tests/*-demo.cjs. dutch-auction has neither, so it must stay out of the
        artifact until it does. The loader still knows about it, which is why
        this is checked here rather than trusted to the allowlist alone.
        """
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)

            for name in ('team-spirit-hh', 'dc-rs', 'mel-features', 'wheel-of-fortune'):
                self.assertTrue((out / 'js/demos' / f'{name}.js').is_file(), name)
            self.assertFalse((out / 'js/demos/dutch-auction.js').exists(),
                             'dutch-auction has no fidelity diff and must not ship')

            listing = (out / 'experiments.html').read_text()
            self.assertNotIn('?demo=dutch-auction', listing)
            for name in ('team-spirit-hh', 'dc-rs', 'mel-features', 'wheel-of-fortune'):
                self.assertIn(f'?demo={name}', listing)

            self.assertTrue((out / 'js/experiment-demo-loader.js').is_file())
            self.assertTrue((out / 'experiment-demo-viewer.html').is_file())

            # Each reviewed demo is reachable from its project page.
            for project in ('team-spirit-hh', 'discrete-choice-rating',
                            'melanoma-features', 'wheel-of-fortune'):
                page = (out / 'projects' / f'{project}.html').read_text()
                self.assertIn('experiment-demo-viewer.html?demo=', page, project)

    def test_published_lesion_images_are_licence_clean(self):
        """Only CC-0 and CC-BY may ship. 7,107 of the study's 10,000 images are
        CC-BY-NC and serving one would be a licence breach, so the manifest is
        checked against what actually lands in the artifact."""
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            folder = out / 'assets/images/demos/mel-features'
            manifest = json.loads((folder / 'manifest.json').read_text())
            allowed = {record['isic_id']: record['licence'] for record in manifest['images']}
            shipped = sorted(p.stem for p in folder.glob('*.jpg'))
            self.assertTrue(shipped, 'no lesion images were published')
            for isic_id in shipped:
                self.assertIn(isic_id, allowed, f'{isic_id} is not in the manifest')
                self.assertIn(allowed[isic_id], ('CC-0', 'CC-BY'),
                              f'{isic_id} is {allowed[isic_id]}')

    def test_summary_offers_the_walkthrough_and_the_walkthrough_returns(self):
        """A reader who lands on either page can reach the other, and a
        project without a walkthrough mentions none."""
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            project = (out / 'projects/melanoma-features.html').read_text()
            walkthrough = (out / 'walkthroughs/melanoma-features.html').read_text()
            self.assertIn('href="/walkthroughs/melanoma-features.html" class="button"', project)
            self.assertIn('href="/projects/melanoma-features.html"', walkthrough)
            self.assertNotIn('/walkthroughs/', (out / 'projects/grin.html').read_text())

    def test_every_published_page_has_exactly_one_h1(self):
        """A project's content.md uses ## for its sections; a # would render a
        second <h1> under the project title. Caught in CI before, which is one
        push too late."""
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            for page in sorted(out.rglob('*.html')):
                count = page.read_text().count('<h1')
                where = page.relative_to(out)
                if page.parent.name in ('projects', 'walkthroughs'):
                    self.assertEqual(count, 1, f'{where} has {count} h1 elements')
                else:
                    # experiment-demo-viewer.html sets its heading at runtime.
                    self.assertLessEqual(count, 1, f'{where} has {count} h1 elements')

    def test_image_size_reads_an_svg_thumbnail(self):
        """A vector thumbnail must still get width and height on the tile, or
        the grid reflows as it loads."""
        svg = ROOT / 'assets/images/project-icons/iat-independence-profiles.svg'
        self.assertEqual(image_size(svg), (720, 432))

    def test_tiles_link_to_a_walkthrough_only_where_one_exists(self):
        """Every tile offers its summary. Only a project with a walkthrough
        offers a second action, and the tile is no longer one wrapping link."""
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            research = (out / 'research.html').read_text()
            # Counted from the publish index, so adding a project does not mean
            # editing three magic numbers in here.
            published = len(IDS)
            walkthroughs = sum(1 for pid in WALKTHROUGH_PAGES if pid in IDS)
            self.assertIn('href="/walkthroughs/melanoma-features.html" class="tile-action', research)
            self.assertEqual(research.count('>Summary<span class="visually-hidden">'), published,
                             'every project offers its summary')
            self.assertEqual(research.count('>Walkthrough<span class="visually-hidden">'), walkthroughs,
                             'a walkthrough action only where a walkthrough exists')
            self.assertNotIn('<a href="/projects/grin.html" class="research-tile"', research)
            self.assertEqual(research.count('<article class="research-tile">'), published,
                             'a tile is a card, never a wrapping link')
            self.assertEqual(research.count('<div class="tile-actions">'), published,
                             'one actions container per tile')
            # The walkthrough is painted first, so it must come first in the
            # DOM too or tab order contradicts reading order.
            melanoma = research[research.index('melanoma-features-demo.png'):]
            melanoma = melanoma[:melanoma.index('</article>')]
            self.assertLess(melanoma.index('/walkthroughs/melanoma-features.html'),
                            melanoma.index('/projects/melanoma-features.html'),
                            'the walkthrough action leads in the DOM')

    def test_walkthrough_publishes_beside_its_project_summary(self):
        """melanoma-features has both a templated summary at its project URL
        and a hand-written walkthrough at its own. Each is published once, the
        walkthrough keeps the shared furniture, and neither leaks into the
        other."""
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            project = (out / 'projects/melanoma-features.html').read_text()
            walkthrough = (out / 'walkthroughs/melanoma-features.html').read_text()
            self.assertIn('Measuring what an image looks like', project)
            self.assertNotIn('id="btl-scale-mount"', project)
            self.assertIn('id="btl-scale-mount"', walkthrough)
            self.assertIn('rel="canonical" href="https://murraysbennett.com/walkthroughs/melanoma-features.html"',
                          walkthrough)
            self.assertIn('nav-links', walkthrough)
            self.assertFalse((out / 'melanoma-perception.html').exists(),
                             'the walkthrough must not also exist at its source filename')
            sitemap = (out / 'sitemap.xml').read_text()
            self.assertEqual(sitemap.count('/projects/melanoma-features.html'), 1)
            self.assertEqual(sitemap.count('/walkthroughs/melanoma-features.html'), 1)

    def test_favicon_is_published_and_linked_on_every_page(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            for name in ('favicon.ico', 'favicon.svg', 'apple-touch-icon.png'):
                self.assertTrue((out / name).is_file(), name)
            pages = list(out.rglob('*.html'))
            self.assertGreater(len(pages), 10)
            for page in pages:
                text = page.read_text()
                self.assertIn('<link rel="icon" href="/favicon.ico" sizes="any" />', text, page.name)
                self.assertIn('<link rel="icon" href="/favicon.svg" type="image/svg+xml" />', text, page.name)

    def test_missing_project_content_fails_build(self):
        with tempfile.TemporaryDirectory() as temp:
            source = Path(temp) / 'source'
            source.mkdir()
            shutil.copytree(ROOT / 'data', source / 'data')
            (source / 'data/projects/grin/content.md').unlink()
            with self.assertRaisesRegex(Exception, 'missing'):
                build(source, Path(temp) / 'site')

    def test_relative_asset_reference_is_checked(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / 'site'
            build(ROOT, out)
            (out / 'assets/images/sprites/web-design-worker.gif').unlink()
            with self.assertRaisesRegex(FileNotFoundError, 'web-design-worker'):
                validate(out)


if __name__ == '__main__':
    unittest.main()
