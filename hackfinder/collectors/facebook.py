"""Facebook: public event search (logged out) and each event page. Unlike the other social collectors the
event page itself is the event: title, start time, online flag and ticket link come from its embedded data.
Location is not taken: logged-out pages also embed nearby suggested events, so places are ambiguous."""
import re
from html import unescape
from datetime import datetime, timezone
from urllib.parse import quote
from hackfinder.models import Event
from ._social_util import Browser, FetchError, clean_url, config, kind_for, now_utc
from ._vertical_util import browser_worker

SOURCE = {"id": "facebook", "name": "Facebook Events", "url": "https://www.facebook.com/events/",
          "method": "scrape", "default_kind": "mixed"}
MAX_EVENTS = 40
# Search results also hold galas and conferences: keep names that read as a hackathon (not "hacker(s)").
HACK = re.compile(r"\bhack(?!ers?\b)|buildathon|\bbuild[- ]day\b|\bgame[ -]?jam\b|\bctf\b", re.I)


def event_ids(html):
    return list(dict.fromkeys(re.findall(r"/events/(\d{8,})/", html.replace("\\/", "/"))))


def parse_event(html, event_id, now=None):
    now = now or now_utc()
    title = re.search(r'<meta property="og:title" content="([^"]+)"', html)
    start = re.search(r'"current_start_timestamp":(\d{9,})', html)
    if not title or not start or re.search(r'"is_canceled":true', html) or not HACK.search(unescape(title.group(1))):
        return None
    begins = datetime.fromtimestamp(int(start.group(1)), timezone.utc)
    if begins < now.replace(hour=0, minute=0, second=0, microsecond=0):
        return None
    name = unescape(title.group(1)).strip()
    online = re.search(r'"is_online":(true|false)', html)
    ticket = re.search(r'"event_buy_ticket_url":"([^"]+)"', html)
    signals = {"social_url": f"https://www.facebook.com/events/{event_id}/"}
    if ticket and (url := clean_url(ticket.group(1).replace("\\/", "/"))):
        signals["ticket_url"] = url
    kind = kind_for(name)
    kind = "hackathon" if kind == "unknown" else kind
    return Event(source="facebook", source_id=event_id, url=signals["social_url"], title=name, start=begins,
                 format="online" if online and online.group(1) == "true" else "unknown", signals=signals,
                 kind=kind, confidence=0.8, classified_by="source")


def collect():
    return browser_worker("facebook")


def _collect():
    from hackfinder.browser import cdp_page
    events, ids = {}, []
    with cdp_page() as page:
        browser = Browser(page, "facebook")
        for q in config()["queries"]:
            for event_id in event_ids(browser.get(f"https://www.facebook.com/events/search/?q={quote(q)}")):
                if event_id not in ids:
                    ids.append(event_id)
        for event_id in ids[:MAX_EVENTS]:
            try:
                event = parse_event(browser.get(f"https://www.facebook.com/events/{event_id}/"), event_id)
            except FetchError:
                continue
            if event:
                events[event.url] = event
    return list(events.values())
