"""createwith.com hackathons: the global and city listing pages show a subset, so event pages are also
taken from the sitemap, whose slugs end in the event month ("...-mar-2027"). Each event page has Event JSON-LD."""
import re
from datetime import datetime, timezone
from ._listing_util import details, sitemap_rows
from ._organizer_util import fetch
from ._platforms_util import client

SOURCE = {"id": "createwith", "name": "Create With", "url": "https://createwith.com/hackathons",
          "method": "scrape", "default_kind": "hackathon"}
BASE = "https://createwith.com"


def links(html):
    return list(dict.fromkeys(BASE + h for h in re.findall(r'href="(/event/[a-z0-9-]+)"', html)))


def cities(html):
    return list(dict.fromkeys(BASE + h for h in re.findall(r'href="(/hackathons/[a-z0-9-]+)"', html)))


MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
LIKE = re.compile(r"hack|thon\b|thon-|jam|buildathon|build-day|ctf", re.I)


def upcoming_months(now, ahead=12):
    return {f"{MONTHS[(now.month - 1 + i) % 12]}-{now.year + (now.month - 1 + i) // 12}" for i in range(ahead)}


def from_sitemap(locs, now):
    months = upcoming_months(now)
    out = []
    for loc in locs:
        slug = loc.rstrip("/").rsplit("/", 1)[-1]
        hit = re.search(r"-([a-z]{3}-\d{4})$", slug)
        if "/event/" in loc and hit and hit.group(1) in months and LIKE.search(slug):
            out.append(loc)
    return out


def collect():
    with client() as c:
        first = fetch(c, SOURCE["url"]).text
        urls = links(first)
        for page in cities(first):
            urls += links(fetch(c, page).text)
        urls += from_sitemap([loc for loc, _ in sitemap_rows(c, BASE + "/sitemap.xml")], datetime.now(timezone.utc))
    return details("createwith", urls, limit=300)
