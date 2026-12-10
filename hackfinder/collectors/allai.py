"""allai.events: AI event directory. Its events.xml sitemap lists current events; pages whose slug reads
like a hackathon are opened and kept from their Event JSON-LD."""
import re
from datetime import datetime, timedelta, timezone
from ._listing_util import HACK, details, sitemap_rows
from ._platforms_util import client

SOURCE = {"id": "allai", "name": "All AI Events", "url": "https://allai.events/",
          "method": "scrape", "default_kind": "hackathon"}
LIKE = re.compile(r"hack|thon\b|thon-|jam|buildathon|build-day|ctf", re.I)


def from_sitemap(locs):
    return [loc for loc in locs if "/event/" in loc and LIKE.search(loc.rstrip("/").rsplit("/", 1)[-1])]


def collect():
    with client() as c:
        urls = from_sitemap([loc for loc, _ in sitemap_rows(c, "https://allai.events/events.xml")])
    return [e for e in details("allai", urls, limit=300) if plausible(e)]


def plausible(event, now=None):
    """Hackathon-named, not years ahead, and not a long-running listing (directory entries are
    user-submitted and include evergreen ticket pages)."""
    now = now or datetime.now(timezone.utc)
    if not HACK.search(event.title or "") or not event.start or event.start > now + timedelta(days=400):
        return False
    return not event.end or event.end - event.start <= timedelta(days=120)
