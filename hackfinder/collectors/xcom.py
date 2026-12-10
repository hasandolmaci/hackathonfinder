"""X (Twitter): public profile timelines of hackathon organizers, logged out. Search and hashtags require
login on X, so only the accounts in social_sources.json are read. Logged-out posts show no timestamp; the
post id encodes it (snowflake), which keeps the 30-day window."""
import re
from datetime import datetime, timezone
from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._social_util import config, guarded, post, run
from ._vertical_util import browser_worker

SOURCE = {"id": "xcom", "name": "X", "url": "https://x.com/", "method": "scrape", "default_kind": "mixed"}


def posted(status_id):
    return datetime.fromtimestamp(((int(status_id) >> 22) + 1288834974657) / 1000, timezone.utc)


def parse(html, now=None):
    posts = []
    for node in HTMLParser(html).css("article"):
        status = next((n.attributes.get("href") for n in node.css('a[href*="/status/"]')
                       if re.search(r"/status/\d+$", n.attributes.get("href") or "")), None)
        if not status:
            continue
        links = [n.attributes.get("href") for n in node.css('a[href^="https://t.co/"]')]
        row = post("https://x.com" + status if status.startswith("/") else status,
                   posted(status.rsplit("/", 1)[1]), urls=links, now=now)
        if row:
            posts.append(row)
    return posts


def listings(browser, now):
    yield from guarded("xcom", config()["x"], lambda account: parse(browser.get(f"https://x.com/{account}"), now))


def collect():
    return browser_worker("xcom")


def _collect():
    return run("xcom", listings)
