"""sprintd's public event cards and organizer-provided JSON-LD. No account needed."""
import json
import re
import time
from urllib.parse import urlsplit

from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._country_sites import to_event
from ._organizer_util import fetch
from ._platforms_util import absolute, client, utc
from ._vertical_util import robots, walk

SOURCE = {"id": "sprintd", "name": "sprintd", "url": "https://app.sprintd.org/events",
          "method": "api", "default_kind": "hackathon"}


def event_urls(html):
    urls = []
    for a in HTMLParser(html).css('a[href]'):
        url = absolute(a.attributes["href"], SOURCE["url"])
        if url and urlsplit(url).netloc == "app.sprintd.org" and re.fullmatch(r"/events/[^/]+", urlsplit(url).path):
            if url not in urls:
                urls.append(url)
    if not urls:
        tree = HTMLParser(html)
        if not tree.css_first('main') or not re.search(r"no (?:upcoming |published )?(?:events|sprints)", tree.text(), re.I):
            raise RuntimeError("sprintd listing has no event cards")
    return urls


def parse(html, page_url):
    events, found = {}, False
    for script in HTMLParser(html).css('script[type="application/ld+json"]'):
        try:
            rows = list(walk(json.loads(script.text())))
        except ValueError:
            continue
        for node in rows:
            if node.get("@type") != "Event":
                continue
            found = True
            # Keep the event page even when an offer/organizer links to an account.
            event = to_event(dict(node, offers=None, organizer=None), page_url, "sprintd", None, html)
            if event:
                org = node.get("organizer") or {}
                event.organizer = org.get("name") or SOURCE["name"]
                event.source_id = urlsplit(page_url).path.rsplit("/", 1)[-1]
                offer = node.get("offers") or {}
                if isinstance(offer, dict):
                    event.registration_deadline = utc(offer.get("validThrough"))
                    if offer.get("price") is not None:
                        event.signals["paid_entry"] = float(offer["price"]) > 0
                events[event.url] = event
    if not found:
        raise RuntimeError("sprintd event page has no Event JSON-LD")
    return list(events.values())


def collect():
    events = {}
    with client() as c:
        robots(c, SOURCE["url"])
        time.sleep(1.1)
        for url in event_urls(fetch(c, SOURCE["url"]).text):
            robots(c, url)
            for event in parse(fetch(c, url).text, url):
                events[event.url] = event
    return list(events.values())
