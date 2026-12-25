"""Verify the offline build and input archive without contacting the publisher."""
from pathlib import Path
import io
import json
import re
import unittest
import zipfile
from scripts.bundle import bundle
from scripts.refresh_ecb import validate

ROOT = Path(__file__).resolve().parents[1]


class OfflineTests(unittest.TestCase):
    def test_no_external_assets(self):
        page = bundle()
        self.assertNotIn("<script src", page)
        self.assertNotIn('rel="stylesheet"', page)
        self.assertNotRegex(page, r'(?:href|src)="https?://')
        self.assertEqual(page.count("<script>"), 5)
        self.assertIn('lang="en"', page)
        self.assertNotRegex(page, r"[\u3400-\u9fff]")

    def test_unchanged_archive_roundtrip(self):
        js = (ROOT / "data/ecb.js").read_text()
        raw = json.loads(js.split("globalThis.ECB_CSV = ")[1].strip().removesuffix(";"))
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w") as z:
            z.writestr("eurofxref-hist.csv", raw)
        restored, dates = validate(data.getvalue())
        self.assertEqual(raw, restored)
        self.assertGreater(len(dates), 7000)
        self.assertTrue(dates[0] > dates[-1])

    def test_dom_bindings(self):
        page = (ROOT / "index.html").read_text()
        code = (ROOT / "src/app.js").read_text()
        ids = re.findall(r'\bid="([^"]+)"', page)
        self.assertEqual(len(ids), len(set(ids)))
        expected = set(re.findall(r'\$\("([A-Za-z][\w-]+)"\)', code))
        expected.discard("m-rw")
        self.assertFalse(expected.difference(ids))

    def test_no_silent_network_or_storage(self):
        for name in ["app", "engine", "charts", "data"]:
            text = (ROOT / f"src/{name}.js").read_text()
            self.assertNotRegex(text, r"fetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|sendBeacon")


if __name__ == "__main__":
    unittest.main()
