"""devhunt.org hackathon pages: each region/topic page embeds an ItemList of up to 100 upcoming Event
objects whose url is the organizer's own page."""
import json
import re
from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._country_sites import to_event
from ._organizer_util import fetch
from ._platforms_util import client
from ._vertical_util import walk

SOURCE = {"id": "devhunt", "name": "DevHunt", "url": "https://devhunt.org/hackathons",
          "method": "scrape", "default_kind": "hackathon"}


def pages(html):
    return list(dict.fromkeys("https://devhunt.org" + h for h in re.findall(r'href="(/hackathons/[a-z0-9-]+)"', html)))


def parse(html):
    events = []
    for script in HTMLParser(html).css('script[type="application/ld+json"]'):
        try:
            data = json.loads(script.text())
        except ValueError:
            continue
        for node in walk(data):
            if node.get("@type") != "ListItem" or not isinstance(node.get("item"), dict):
                continue
            item = node["item"]
            if item.get("@type") != "Event" or not item.get("url"):
                continue
            event = to_event(item, item["url"], "devhunt", None, "")
            if event:
                events.append(event)
    return events


def collect():
    found = {}
    with client() as c:
        first = fetch(c, SOURCE["url"]).text
        for html in [first] + [fetch(c, url).text for url in pages(first)]:
            for event in parse(html):
                found.setdefault(event.url, event)
    return list(found.values())
