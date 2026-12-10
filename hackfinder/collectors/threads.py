"""Threads: the public search page (logged out) for each query, newest first. Outbound links are wrapped
as l.threads.com/?u=<url>; the real destination is unwrapped before resolving."""
import re
from urllib.parse import parse_qs, quote, urlsplit
from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._social_util import config, guarded, post, run
from ._vertical_util import browser_worker

SOURCE = {"id": "threads", "name": "Threads", "url": "https://www.threads.com/", "method": "scrape", "default_kind": "mixed"}
POST = re.compile(r"^/@[\w.]+/post/[\w-]+$")


def _unwrap(href):
    parts = urlsplit(href or "")
    return parse_qs(parts.query).get("u", [None])[0] if parts.netloc == "l.threads.com" else None


def parse(html, now=None):
    posts, seen = [], set()
    for time_node in HTMLParser(html).css("time[datetime]"):
        node, path = time_node, None
        for _ in range(15):  # climb to the smallest container that holds exactly one post
            node = node.parent
            if node is None:
                break
            ids = {a.attributes.get("href") for a in node.css("a[href]") if POST.match(a.attributes.get("href") or "")}
            if len(ids) > 1:
                break
            if len(ids) == 1 and node.css('a[href*="l.threads.com"]'):
                path = ids.pop()
                break
        if not path or path in seen:
            continue
        seen.add(path)
        links = [u for a in node.css('a[href*="l.threads.com"]') if (u := _unwrap(a.attributes.get("href")))]
        row = post("https://www.threads.com" + path, time_node.attributes["datetime"], urls=links, now=now)
        if row:
            posts.append(row)
    return posts


def listings(browser, now):
    yield from guarded("threads", config()["queries"],
                       lambda q: parse(browser.get(f"https://www.threads.com/search?q={quote(q)}&filter=recent"), now))


def collect():
    return browser_worker("threads")


def _collect():
    return run("threads", listings)
