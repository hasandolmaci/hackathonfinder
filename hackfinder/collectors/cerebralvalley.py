"""Cerebral Valley: the schema.org ItemList its public event pages ship (no API; /api/ is disallowed).

The directory lists AI events from many hosts (its own /e/ pages, Luma, AWS, university calendars).
Only items named like a hackathon are kept: CV also types workshops, meetups and pitch calls as
"Hackathon", so its @type alone is not trusted. Luma duplicates merge in dedupe.
"""
import json
import re
import time
from hackfinder.models import Event
from ._vertical_util import client, robots, schema_event

SOURCE = {"id": "cerebralvalley", "name": "Cerebral Valley", "url": "https://cerebralvalley.ai/events",
          "method": "api", "default_kind": "hackathon"}
PAGES = [SOURCE["url"]] + [f"{SOURCE['url']}/{city}" for city in
         ("san-francisco", "new-york", "boston", "seattle", "london", "paris", "remote")]
HACK = re.compile(r"\bhack(?!ers?\b)|buildathon|\bbuild[- ]day\b|\bgame jam\b", re.I)  # not "hacker(s)"


def _payload(html):
    """Next.js streams the page as self.__next_f.push([1, "..."]) string chunks; join and decode them."""
    chunks = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)', html, re.S)
    text = "".join(json.loads('"' + c + '"') for c in chunks)
    return text + "".join(re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', html, re.S))


def items(html):
    text, found, decoder = _payload(html), [], json.JSONDecoder()
    for m in re.finditer(r'\{"@context":\s*"https://schema\.org",\s*"@type":\s*"ItemList"', text):
        try:
            obj, _ = decoder.raw_decode(text[m.start():])
        except ValueError:
            continue
        found += [x["item"] for x in obj.get("itemListElement", []) if isinstance(x.get("item"), dict)]
    return found


def parse(html, base=SOURCE["url"]):
    events = {}
    for raw in items(html):
        if not HACK.search(raw.get("name") or ""):
            continue
        event = schema_event(raw, "cerebralvalley", base, "hackathon", tags=("ai",))
        if event is not None:
            event.url = event.url.split("?utm_")[0]
            if event.location in ("Other", "Remote"):  # CV placeholders, not places
                event.format = "online" if event.location == "Remote" else "unknown"
                event.location = None
            events.setdefault(event.url, event)
    return list(events.values())


def collect():
    events = {}
    with client(timeout=20) as c:
        c.headers["Accept"] = "text/html"
        for url in PAGES:
            robots(c, url)
            r = c.get(url)
            if r.status_code == 404:
                continue
            r.raise_for_status()
            for event in parse(r.text, url):
                events.setdefault(event.url, event)
            time.sleep(1.2)
    return list(events.values())
