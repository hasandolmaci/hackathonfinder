"""dev.events hackathon listings per continent (and online). The listing pages embed one
EducationEvent JSON-LD block per event; promoted non-hackathon entries are dropped by name."""
import json
import re
from selectolax.lexbor import LexborHTMLParser as HTMLParser
from ._country_sites import to_event
from ._listing_util import HACK
from ._organizer_util import fetch
from ._platforms_util import client

SOURCE = {"id": "devevents", "name": "dev.events", "url": "https://dev.events/hackathons",
          "method": "scrape", "default_kind": "hackathon"}
REGIONS = ["", "/AF", "/AS", "/EU", "/NA", "/OC", "/ON", "/SA"]


def parse(html, page_url):
    events = []
    for script in HTMLParser(html).css('script[type="application/ld+json"]'):
        try:
            node = json.loads(script.text())
        except ValueError:
            continue
        if not isinstance(node, dict) or "Event" not in str(node.get("@type")):
            continue
        if not HACK.search(f"{node.get('name', '')} {(node.get('description') or '')[:200]}"):
            continue
        url = node.get("url") or page_url
        event = to_event(dict(node, offers=None, organizer=None), url, "devevents", None, "")
        if event:
            events.append(event)
    return events


def collect():
    found = {}
    with client() as c:
        for region in REGIONS:
            url = SOURCE["url"] + region
            for event in parse(fetch(c, url).text, url):
                found.setdefault(event.url, event)
    return list(found.values())
