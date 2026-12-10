"""Telegram: public channel previews at t.me/s/<channel> (no app, no login), paged with ?before=<id>."""
from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._social_util import MAX_PAGES, config, guarded, post, run
from ._vertical_util import browser_worker

SOURCE = {"id": "telegram", "name": "Telegram", "url": "https://t.me/s/hackathons", "method": "scrape", "default_kind": "mixed"}


def parse(html, now=None):
    tree, posts = HTMLParser(html), []
    for node in tree.css(".tgme_widget_message[data-post]"):
        stamp = node.css_first("time[datetime]")
        text = node.css_first(".tgme_widget_message_text")
        if not stamp or not text:
            continue
        row = post("https://t.me/" + node.attributes["data-post"], stamp.attributes["datetime"],
                   html=text.html or "", base="https://t.me/", now=now)
        if row:
            posts.append(row)
    more = tree.css_first("a.tme_messages_more[href]")
    return posts, ("https://t.me" + more.attributes["href"]) if more else None


def listings(browser, now):
    yield from guarded("telegram", config()["telegram"], lambda channel: _channel(browser, channel, now))


def _channel(browser, channel, now):
    url = f"https://t.me/s/{channel}"
    for _ in range(MAX_PAGES):
        posts, url = parse(browser.get(url), now)
        yield from posts
        if not posts or not url:  # older than 30 days or the channel start
            break


def collect():
    return browser_worker("telegram")


def _collect():
    return run("telegram", listings)
