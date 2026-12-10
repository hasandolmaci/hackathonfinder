"""Mastodon: public hashtag timelines (/api/v1/timelines/tag/<tag>) on a few large instances, which also
carry federated posts. Paged with max_id."""
import re
from ._social_util import MAX_PAGES, config, guarded, post, run
from ._vertical_util import browser_worker

# Hashtag and @mention anchors point back into the fediverse, never at an event.
TAGS = re.compile(r'<a [^>]*class="[^"]*(?:mention|hashtag)[^"]*"[^>]*>.*?</a>', re.S)
SOURCE = {"id": "mastodon", "name": "Mastodon", "url": "https://mastodon.social/tags/hackathon",
          "method": "scrape", "default_kind": "mixed"}


def parse(rows, now=None):
    posts = []
    for s in rows or []:
        card = (s.get("card") or {}).get("url")
        row = post(s.get("url") or s.get("uri"), s.get("created_at"), html=TAGS.sub("", s.get("content") or ""),
                   urls=[card] if card else [], now=now)
        if row:
            posts.append(row)
    return posts, (rows[-1]["id"] if rows else None)


def listings(browser, now):
    seen = set()
    pairs = [(i, t) for i in config()["mastodon"] for t in config()["mastodon_tags"]]
    for p in guarded("mastodon", pairs, lambda pair: _timeline(browser, *pair, now)):
        if p.url not in seen:  # the same federated post appears on every instance
            seen.add(p.url)
            yield p


def _timeline(browser, instance, tag, now):
    max_id = None
    for _ in range(MAX_PAGES):
        url = f"https://{instance}/api/v1/timelines/tag/{tag}?limit=40" + (f"&max_id={max_id}" if max_id else "")
        posts, max_id = parse(browser.get(url, json_body=True), now)
        yield from posts
        if not posts or not max_id:
            break


def collect():
    return browser_worker("mastodon")


def _collect():
    return run("mastodon", listings)
