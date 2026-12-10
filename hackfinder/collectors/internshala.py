"""Internshala Competitions: hackathon category pages (/competitions/hackathons/page/N/); event pages carry
Event JSON-LD. Mostly Indian college and company hackathons."""
import re
from datetime import datetime, timedelta, timezone
from ._listing_util import details, sitemap_rows
from ._organizer_util import fetch
from ._platforms_util import client

SOURCE = {"id": "internshala", "name": "Internshala Competitions", "url": "https://internshala.com/competitions/hackathons/",
          "method": "scrape", "default_kind": "hackathon"}
MAX_LIST = 15
NAV = {"hackathons", "contests", "events", "quizzes", "scholarships", "college-fest", "for-business", "feed",
       "comments", "wp-json", "wp-content", "xmlrpc.php", "category", "tag", "author", "page"}


def links(html):
    found = re.findall(r'href="(?:https://internshala\.com)?/competitions/([a-z0-9-]+)/"', html)
    return [f"https://internshala.com/competitions/{s}/" for s in dict.fromkeys(found) if s not in NAV]


LIKE = re.compile(r"hack|thon\b|thon-|jam|buildathon|ctf", re.I)


def from_sitemap(rows, now, days=75):
    """Posts updated recently whose slug reads like a hackathon; older listing pages drop off the category."""
    since = (now - timedelta(days=days)).date().isoformat()
    return [loc for loc, mod in rows if (mod or "") >= since and LIKE.search(loc.rstrip("/").rsplit("/", 1)[-1])]


def collect():
    urls = []
    with client() as c:
        for n in range(1, MAX_LIST + 1):
            url = SOURCE["url"] + (f"page/{n}/" if n > 1 else "")
            r = c.get(url)
            if r.status_code == 404:
                break
            html = fetch(c, url).text
            urls += links(html)
            if f"/hackathons/page/{n + 1}/" not in html:
                break
        urls += from_sitemap(sitemap_rows(c, "https://internshala.com/competitions/sitemap_index.xml"), datetime.now(timezone.utc))
    return details("internshala", urls, limit=400)
