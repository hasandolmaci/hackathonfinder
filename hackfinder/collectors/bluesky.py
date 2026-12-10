"""Bluesky: the public AppView search API (api.bsky.app, no account) for each query, newest first.
bsky.app's own search needs login; this endpoint does not. Links come from link facets and embeds."""
from urllib.parse import quote
from ._social_util import MAX_PAGES, config, guarded, post, run
from ._vertical_util import browser_worker

SOURCE = {"id": "bluesky", "name": "Bluesky", "url": "https://bsky.app/", "method": "scrape", "default_kind": "mixed"}
API = "https://api.bsky.app/xrpc/app.bsky.feed.searchPosts"


def parse(data, now=None):
    posts = []
    for p in data.get("posts") or []:
        record = p.get("record") or {}
        urls = [f["uri"] for facet in record.get("facets") or [] for f in facet.get("features") or [] if f.get("uri")]
        external = ((p.get("embed") or {}).get("external") or {}).get("uri")
        did, rkey = (p.get("author") or {}).get("did"), str(p.get("uri", "")).rsplit("/", 1)[-1]
        row = post(f"https://bsky.app/profile/{did}/post/{rkey}", record.get("createdAt"),
                   text=record.get("text", ""), urls=urls + ([external] if external else []), now=now)
        if row:
            posts.append(row)
    return posts, data.get("cursor")


def listings(browser, now):
    yield from guarded("bluesky", config()["queries"], lambda q: _query(browser, q, now))


def _query(browser, q, now):
    cursor = None
    for _ in range(MAX_PAGES):
        url = f"{API}?q={quote(q)}&sort=latest&limit=100" + (f"&cursor={quote(cursor)}" if cursor else "")
        posts, cursor = parse(browser.get(url, json_body=True), now)
        yield from posts
        if not posts or not cursor:
            break


def collect():
    return browser_worker("bluesky")


def _collect():
    return run("bluesky", listings)
