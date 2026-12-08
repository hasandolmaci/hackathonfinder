"""AngelHack: its public WordPress REST listing (/wp-json/wp/v2/event).

Only the "hackathon" event type with AngelHack's own "upcoming" or "ongoing" status is kept, so a
listing drops out as soon as AngelHack marks it past. Event pages themselves answer 403 to crawlers,
so dates are not fetched; the REST rows carry title, link and description only.
"""
from hackfinder.models import Event
from ._platforms_util import plain
from ._signals_util import signals
from ._vertical_util import MAX_PAGES, client, get_json, robots, warn_limit

SOURCE = {"id": "angelhack", "name": "AngelHack", "url": "https://angelhack.com/events/",
          "method": "api", "default_kind": "hackathon"}
API = "https://angelhack.com/wp-json/wp/v2/event"
HACKATHON_TYPE = 345           # event-type term "hackathon"
OPEN_STATUSES = (426, 337)     # event-status terms "upcoming", "ongoing" (338 = past)


def parse(rows):
    events = []
    for row in rows:
        if HACKATHON_TYPE not in (row.get("event-type") or []):
            continue
        if not set(row.get("event-status") or []) & set(OPEN_STATUSES):
            continue
        text = plain((row.get("content") or {}).get("rendered"), limit=3000)
        events.append(Event(source="angelhack", source_id=str(row["id"]), url=row["link"],
                            title=plain((row.get("title") or {}).get("rendered")) or row["slug"],
                            description=(text or "")[:500] or None, organizer="AngelHack",
                            signals=signals(text=text), kind="hackathon", confidence=0.9,
                            classified_by="source"))
    return events


def collect():
    events = []
    with client(timeout=20) as c:
        robots(c, API)
        for page in range(1, MAX_PAGES + 1):
            rows = get_json(c, API, params={"event-type": HACKATHON_TYPE, "event-status": ",".join(map(str, OPEN_STATUSES)),
                                             "per_page": 50, "page": page,
                                             "_fields": "id,slug,link,title,content,event-type,event-status"})
            events += parse(rows)
            if len(rows) < 50:
                break
        else:
            warn_limit(__name__)
    return events
