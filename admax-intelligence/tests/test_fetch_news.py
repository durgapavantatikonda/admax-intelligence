"""Tests for scripts/fetch_news.py using local RSS and Atom fixtures (no network).

Run from the repo root:  python3 -m unittest tests/test_fetch_news.py
"""
import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "fetch_news.py"


def rfc822(days_ago):
    d = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days_ago)
    return d.strftime("%a, %d %b %Y %H:%M:%S +0000")


def iso(days_ago):
    d = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days_ago)
    return d.strftime("%Y-%m-%dT%H:%M:%SZ")


RSS = """<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title>Prebid 10 released with new CTV bidding</title><link>https://example.com/a1</link>
<pubDate>{recent}</pubDate><description>&lt;p&gt;Prebid release for programmatic CTV.&lt;/p&gt;</description></item>
<item><title>Local bakery opens new store</title><link>https://example.com/a2</link>
<pubDate>{recent}</pubDate><description>Bread and cakes.</description></item>
<item><title>Old header bidding story</title><link>https://example.com/a3</link>
<pubDate>{old}</pubDate><description>Header bidding history.</description></item>
<item><title>Duplicate link</title><link>https://example.com/a1/</link>
<pubDate>{recent}</pubDate><description>Same article again, cookie consent.</description></item>
</channel></rss>""".format(recent=rfc822(1), old=rfc822(90))

ATOM = """<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Retail media and clean rooms</title>
<link rel="alternate" href="https://example.com/b1"/>
<published>{recent}</published><summary>Measurement for the DSP market.</summary></entry>
</feed>""".format(recent=iso(2))


class FetchNewsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "rss.xml").write_text(RSS, encoding="utf-8")
        (self.tmp / "atom.xml").write_text(ATOM, encoding="utf-8")
        self.out = self.tmp / "news.json"

    def run_script(self, feeds):
        config = {
            "window_days": 30,
            "max_items": 60,
            "keywords": ["programmatic", "ctv", "cookie", "dsp", "measurement", "header bidding", "clean room"],
            "feeds": feeds,
        }
        cfg_path = self.tmp / "feeds.json"
        cfg_path.write_text(json.dumps(config), encoding="utf-8")
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--feeds", str(cfg_path), "--out", str(self.out)],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(self.out.read_text(encoding="utf-8"))

    def test_keyword_filter_dedupe_and_window(self):
        feeds = [
            {"id": "rss", "name": "RSS Test", "url": (self.tmp / "rss.xml").as_uri(), "tier": 2, "require_keywords": True, "enabled": True},
            {"id": "atom", "name": "Atom Test", "url": (self.tmp / "atom.xml").as_uri(), "tier": 1, "require_keywords": False, "enabled": True},
        ]
        data = self.run_script(feeds)
        titles = [i["title"] for i in data["items"]]
        self.assertEqual(data["status"], "ok")
        # Local bakery is dropped (no keyword), old story is dropped (outside window)
        self.assertNotIn("Local bakery opens new store", titles)
        self.assertNotIn("Old header bidding story", titles)
        # Duplicate URL with trailing slash is removed
        self.assertEqual(sum(1 for i in data["items"] if "a1" in i["url"]), 1)
        # Atom item kept, and the RSS item kept
        self.assertIn("Retail media and clean rooms", titles)
        self.assertIn("Prebid 10 released with new CTV bidding", titles)
        # Each item carries source, tier, date and a plain-text summary
        for item in data["items"]:
            self.assertTrue(item["url"].startswith("file://") or item["url"].startswith("https://"))
            self.assertNotIn("<", item["summary"])
            self.assertTrue(item["published"].endswith("Z"))

    def test_failed_feed_is_recorded_and_previous_items_kept(self):
        self.out.write_text(json.dumps({"items": [{"title": "Kept item", "url": "https://example.com/k", "source": "x", "tier": 1, "published": iso(1), "summary": ""}]}), encoding="utf-8")
        feeds = [{"id": "bad", "name": "Broken", "url": (self.tmp / "missing.xml").as_uri(), "tier": 2, "require_keywords": False, "enabled": True}]
        data = self.run_script(feeds)
        self.assertEqual(data["status"], "all_feeds_failed")
        self.assertEqual(data["feeds"][0]["status"], "error")
        self.assertEqual([i["title"] for i in data["items"]], ["Kept item"])

    def test_disabled_feed_is_not_fetched(self):
        feeds = [{"id": "off", "name": "Off", "url": (self.tmp / "missing.xml").as_uri(), "tier": 2, "require_keywords": False, "enabled": False, "note": "test"}]
        data = self.run_script(feeds)
        self.assertEqual(data["feeds"][0]["status"], "disabled")


if __name__ == "__main__":
    unittest.main()
