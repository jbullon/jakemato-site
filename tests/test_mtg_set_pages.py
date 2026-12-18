import json
import pathlib
import tempfile
import unittest
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from scripts import build_mtg_set_pages as pages

ROOT = pathlib.Path(__file__).resolve().parents[1]
GEN = "2026-12-17T23:57:51+00:00"


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.anchors = []
        self.canonicals = []
        self.selects = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a":
            self.anchors.append(attrs.get("href"))
        elif tag == "link" and attrs.get("rel") == "canonical":
            self.canonicals.append(attrs.get("href"))
        elif tag == "select" and attrs.get("id") == "setSelect":
            self.selects.append(attrs)


class PagesTest(unittest.TestCase):
    def make_fixture(self, root):
        tool = root / "tools/mtg-hits"
        (tool / "data/sets").mkdir(parents=True)
        (tool / "index.html").write_text((ROOT / "tools/mtg-hits/index.html").read_text())
        (root / "sitemap.xml").write_text((ROOT / "sitemap.xml").read_text())
        products = [
            {"id":"p:TRK:play","set":"TRK","setName":"Star Trek","name":"Play Booster"},
            {"id":"p:TRK:collector","set":"TRK","setName":"Star Trek","name":"Collector Booster",
             "headliners":[{"name":"Captain & Picard","number":"1701D","set":"TRK","finish":"foil","price":None}]},
            {"id":"p:BLB:play","set":"BLB","setName":"Bloomburrow","name":"Play Booster"},
            {"id":"sld","set":"SLD","setName":"Secret Lair","name":"Test Drop"},
            {"id":"danger","set":"TST","setName":"Set <script> & Test","name":"Collector Booster"},
        ]
        (tool / "data/hits.json").write_text(json.dumps({"generatedAt":GEN,"products":products}))
        for code in ("TRK","BLB","TST"):
            hit = {"name":"Valuable <card>", "set":code, "number":"123", "finish":"foil", "price":42.50}
            mapping = {p["id"]:[hit] for p in products if p["set"] == code}
            (tool / f"data/sets/{code}.json").write_text(json.dumps({"generatedAt":GEN,"hits":mapping}))
        return tool

    def test_pages_have_unique_canonical_crawlable_content_and_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            tool = self.make_fixture(root)
            pages.generate(root)
            trk = (tool / "sets/star-trek/index.html").read_text()
            self.assertIn("<h1>Star Trek Pack Hits</h1>", trk)
            self.assertIn('href="/assets/theme.css?v=2"', trk)
            self.assertIn('class="jm-themed jm-tool"', trk)
            self.assertIn('data-jm-theme-toggle', trk)
            self.assertIn('src="/assets/theme.js?v=1"', trk)
            self.assertIn("Captain &amp; Picard", trk)
            self.assertIn("No verified price", trk)
            self.assertIn("Valuable &lt;card&gt;", trk)
            self.assertIn("$42.50", trk)
            self.assertIn('data-initial-set="TRK"', trk)
            self.assertIn('src="/tools/mtg-hits/pack-hits.js?v=5"', trk)
            parser = PageParser()
            parser.feed(trk)
            self.assertEqual(parser.canonicals, ["https://jakemato.com/tools/mtg-hits/sets/star-trek/"])
            self.assertEqual(parser.selects[0]["data-initial-set"], "TRK")
            directory = (tool / "sets/index.html").read_text()
            self.assertIn("<h1>Browse Magic sets</h1>", directory)
            self.assertIn('href="/assets/theme.css?v=2"', directory)
            self.assertIn('data-jm-theme-toggle', directory)
            parser = PageParser(); parser.feed(directory)
            self.assertIn("/tools/mtg-hits/sets/bloomburrow/", parser.anchors)
            self.assertIn("/tools/mtg-hits/sets/star-trek/", parser.anchors)
            self.assertIn("/tools/mtg-hits/?set=SLD", parser.anchors)
            self.assertNotIn("/pack-hits.js", directory)
            self.assertFalse((tool / "sets/secret-lair").exists())
            self.assertNotIn("<script> & Test", directory)
            urls = [node.text for node in ET.parse(root / "sitemap.xml").iter(f"{{{pages.NS}}}loc")]
            self.assertIn("https://jakemato.com/privacy/",urls)
            self.assertIn("https://jakemato.com/tools/mtg-hits/sets/",urls)
            self.assertIn("https://jakemato.com/tools/mtg-hits/sets/star-trek/",urls)
            self.assertEqual(len(urls),len(set(urls)))
            original = (root / "sitemap.xml").read_text()
            pages.generate(root)
            self.assertEqual((root / "sitemap.xml").read_text(),original)

    def test_generation_mismatch_never_replaces_previous_pages(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            tool = self.make_fixture(root)
            pages.generate(root)
            before = (tool / "sets/star-trek/index.html").read_text()
            shard = tool / "data/sets/TRK.json"
            payload = json.loads(shard.read_text())
            payload["generatedAt"] = "other generation"
            shard.write_text(json.dumps(payload))
            with self.assertRaises(ValueError):
                pages.generate(root)
            self.assertEqual((tool / "sets/star-trek/index.html").read_text(), before)

if __name__ == "__main__":
    unittest.main()
