"""Hacker News: stories mentioning hackathons from the public Algolia search API, last 30 days."""
from datetime import timedelta
from urllib.parse import quote
from ._social_util import MAX_PAGES, config, guarded, now_utc, post, run
from ._vertical_util import browser_worker

SOURCE = {"id": "hackernews", "name": "Hacker News", "url": "https://news.ycombinator.com/",
          "method": "scrape", "default_kind": "mixed"}
API = "https://hn.algolia.com/api/v1/search_by_date"


def parse(data, now=None):
    posts = []
    for hit in data.get("hits") or []:
        row = post(f"https://news.ycombinator.com/item?id={hit.get('objectID')}", hit.get("created_at"),
                   text=hit.get("story_text") or "", urls=[hit["url"]] if hit.get("url") else [], now=now)
        if row:
            posts.append(row)
    return posts, data.get("page", 0) + 1 < data.get("nbPages", 0)


def listings(browser, now):
    yield from guarded("hackernews", config()["queries"], lambda q: _query(browser, q, now))


def _query(browser, q, now):
    since = int(((now or now_utc()) - timedelta(days=30)).timestamp())
    for page in range(MAX_PAGES):
        url = f"{API}?query={quote(q)}&tags=story&hitsPerPage=100&page={page}&numericFilters=created_at_i>{since}"
        posts, more = parse(browser.get(url, json_body=True), now)
        yield from posts
        if not more:
            break


def collect():
    return browser_worker("hackernews")


def _collect():
    return run("hackernews", listings)
