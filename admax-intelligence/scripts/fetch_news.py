#!/usr/bin/env python3
"""Fetch ad-tech industry news from RSS/Atom feeds and write data/news.json.

Standard library only, so it runs in GitHub Actions with no installs.
Usage:  python3 scripts/fetch_news.py [--feeds data/feeds.json] [--out data/news.json]

Rules:
- Only feeds listed and enabled in data/feeds.json are fetched.
- Feeds with require_keywords=true must match an ad-tech keyword in the title or summary.
- Items older than window_days are dropped. Duplicate URLs are removed.
- The page never receives full article text. Each item keeps a short summary and the source link.
- If every feed fails, the previous items are kept and the status is recorded, so the page never goes empty on a bad day.
- Exit code is always 0, so the workflow can commit the status even when a feed is down.
"""
import argparse
import datetime as dt
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

USER_AGENT = "AdMaxIntelligence/1.0 (+https://github.com/) news-aggregator"
TIMEOUT_SECONDS = 25
SUMMARY_MAX = 280
ATOM_NS = "{http://www.w3.org/2005/Atom}"


def log(msg):
    print(msg, file=sys.stderr)


def fetch_bytes(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
        return resp.read()


def strip_html(text):
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def truncate(text, limit=SUMMARY_MAX):
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut.rstrip(" ,;:") + "…"


def parse_date(value):
    if not value:
        return None
    value = value.strip()
    try:
        d = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        try:
            d = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.astimezone(dt.timezone.utc)


def text_of(element, *names):
    for name in names:
        child = element.find(name)
        if child is not None and child.text:
            return child.text.strip()
    return ""


def parse_feed(xml_bytes):
    """Return a list of dicts: title, url, published (datetime or None), summary."""
    root = ET.fromstring(xml_bytes)
    items = []
    # RSS 2.0
    for item in root.iter("item"):
        link = text_of(item, "link") or text_of(item, "guid")
        summary = text_of(item, "{http://purl.org/rss/1.0/modules/content/}encoded", "description")
        items.append({
            "title": strip_html(text_of(item, "title")),
            "url": link,
            "published": parse_date(text_of(item, "pubDate", "{http://purl.org/dc/elements/1.1/}date")),
            "summary": strip_html(summary),
        })
    # Atom
    for entry in root.iter(ATOM_NS + "entry"):
        link = ""
        for link_el in entry.findall(ATOM_NS + "link"):
            rel = link_el.get("rel", "alternate")
            if rel == "alternate" and link_el.get("href"):
                link = link_el.get("href")
                break
        if not link:
            link = text_of(entry, ATOM_NS + "id")
        summary = text_of(entry, ATOM_NS + "summary", ATOM_NS + "content")
        published = parse_date(text_of(entry, ATOM_NS + "published", ATOM_NS + "updated"))
        items.append({
            "title": strip_html(text_of(entry, ATOM_NS + "title")),
            "url": link,
            "published": published,
            "summary": strip_html(summary),
        })
    return items


def normalise_url(url):
    url = url.strip().split("#")[0].rstrip("/")
    return url.lower()


def matches_keywords(text, keywords):
    lowered = text.lower()
    for kw in keywords:
        pattern = r"(?<![a-z0-9])" + re.escape(kw.lower()) + r"(?![a-z0-9])"
        if re.search(pattern, lowered):
            return True
    return False


def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def load_existing(path):
    try:
        return load_json(path)
    except (OSError, ValueError):
        return {"items": []}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--feeds", default="data/feeds.json")
    parser.add_argument("--out", default="data/news.json")
    args = parser.parse_args()

    config = load_json(args.feeds)
    keywords = config.get("keywords", [])
    window_days = int(config.get("window_days", 30))
    max_items = int(config.get("max_items", 60))
    now = dt.datetime.now(dt.timezone.utc)
    cutoff = now - dt.timedelta(days=window_days)

    feed_status = []
    collected = []

    for feed in config.get("feeds", []):
        if not feed.get("enabled"):
            feed_status.append({"id": feed["id"], "name": feed["name"], "status": "disabled", "items": 0, "error": feed.get("note", "")})
            continue
        try:
            raw = fetch_bytes(feed["url"])
            entries = parse_feed(raw)
        except Exception as exc:  # network, HTTP, or XML errors are all recorded the same way
            msg = f"{type(exc).__name__}: {exc}"
            log(f"[error] {feed['name']}: {msg}")
            feed_status.append({"id": feed["id"], "name": feed["name"], "status": "error", "items": 0, "error": msg[:200]})
            continue

        kept = 0
        for entry in entries:
            if not entry["title"] or not entry["url"] or entry["published"] is None:
                continue
            if entry["published"] < cutoff:
                continue
            if feed.get("require_keywords") and not matches_keywords(entry["title"] + " " + entry["summary"], keywords):
                continue
            collected.append({
                "title": entry["title"],
                "url": entry["url"].strip(),
                "source": feed["name"],
                "source_id": feed["id"],
                "tier": feed.get("tier", 2),
                "published": entry["published"].isoformat().replace("+00:00", "Z"),
                "summary": truncate(entry["summary"]),
            })
            kept += 1
        feed_status.append({"id": feed["id"], "name": feed["name"], "status": "ok", "items": kept, "error": ""})
        log(f"[ok] {feed['name']}: {kept} items in window")

    # Deduplicate by normalised URL, keeping the entry from the higher-tier source first
    collected.sort(key=lambda i: (i["tier"], -dt.datetime.fromisoformat(i["published"].replace("Z", "+00:00")).timestamp()))
    seen = set()
    unique = []
    for item in collected:
        key = normalise_url(item["url"])
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)

    # Newest first, then cap the list
    unique.sort(key=lambda i: i["published"], reverse=True)
    unique = unique[:max_items]

    any_ok = any(f["status"] == "ok" for f in feed_status)
    if any_ok:
        status = "ok" if unique else "no_items_in_window"
        items = unique
        message = "" if unique else "Feeds responded, but no ad-tech items fell inside the window."
    else:
        previous = load_existing(args.out)
        items = previous.get("items", [])
        status = "all_feeds_failed"
        message = "All enabled feeds failed on this run. The items shown are from the last successful run."

    output = {
        "generated_at": now.isoformat().replace("+00:00", "Z"),
        "window_days": window_days,
        "status": status,
        "message": message,
        "feeds": feed_status,
        "items": items,
    }
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(output, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    log(f"[done] status={status} items={len(items)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
