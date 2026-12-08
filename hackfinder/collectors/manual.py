"""Hand-checked submissions: events organizers sent through the 'Submit an event' issue form.

Reads manual_events.json (edited by hand after review); no network access. Entries whose dates have
passed are skipped, so the site never shows them even if the file is not cleaned up yet.
"""
import json
from pathlib import Path
from urllib.parse import urlsplit
from hackfinder.models import Event
from ._platforms_util import current
from ._signals_util import reward, signals
from ._vertical_util import dt

SOURCE = {"id": "manual", "name": "Submitted events", "url": "https://github.com/hasandolmaci/hackathonfinder/issues",
          "method": "api", "default_kind": "mixed"}
FILE = Path(__file__).with_name("manual_events.json")
KINDS = {"hackathon", "game_jam", "ctf", "coding_competition", "ideathon"}
FORMATS = {"online", "in-person", "hybrid"}


def parse(rows):
    events = []
    for row in rows:
        url, title = str(row.get("url") or "").strip(), str(row.get("title") or "").strip()
        if urlsplit(url).scheme != "https" or not title:
            continue
        start, end = dt(row.get("start")), dt(row.get("end"))
        if not (start or end) or not current(start, end, date_only=True):
            continue
        kind = row.get("kind") if row.get("kind") in KINDS else "unknown"
        events.append(Event(source="manual", url=url, title=title, start=start, end=end,
                            registration_deadline=dt(row.get("deadline")),
                            format=row.get("format") if row.get("format") in FORMATS else "unknown",
                            location=row.get("location") or None, country=row.get("country") or None,
                            organizer=row.get("organizer") or None, prize=row.get("prize") or None,
                            description=row.get("description") or None, tags=list(row.get("tags") or []),
                            signals=signals(text=row.get("description"), **reward(row.get("prize") or "")),
                            kind=kind, confidence=0.95 if kind != "unknown" else 0,
                            classified_by="manual" if kind != "unknown" else "none"))
    return events


def collect():
    return parse(json.loads(FILE.read_text(encoding="utf-8")).get("events") or [])
