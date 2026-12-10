"""Reddit: public subreddit pages (logged out). The JSON API answers 403 and old.reddit needs an account,
so posts are read from the server-rendered <shreddit-post> elements: link posts carry content-href and
text posts carry a body excerpt; both feed the shared social resolver."""
from urllib.parse import urljoin
from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._social_util import config, guarded, post, run
from ._vertical_util import browser_worker

SOURCE = {"id": "reddit", "name": "Reddit", "url": "https://www.reddit.com/r/hackathon/",
          "method": "scrape", "default_kind": "mixed"}
BASE = "https://www.reddit.com"


def parse(html, now=None):
    posts = []
    for node in HTMLParser(html).css("shreddit-post"):
        a = node.attributes
        permalink = a.get("permalink")
        if not permalink:
            continue
        href = a.get("content-href") or ""
        urls = [] if "reddit.com" in href or href.startswith("/") else [href]
        row = post(urljoin(BASE, permalink), a.get("created-timestamp", "").replace("+0000", "+00:00"),
                   html=node.html or "", urls=urls, base=BASE, now=now)
        if row:
            posts.append(row)
    return posts


def listings(browser, now):
    yield from guarded("reddit", config()["reddit"], lambda sub: parse(browser.get(f"{BASE}/r/{sub}/new/"), now))


def collect():
    return browser_worker("reddit")


def _collect():
    return run("reddit", listings)
