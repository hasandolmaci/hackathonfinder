"""createwith.com hackathon listings (global page plus city pages), each event page has Event JSON-LD."""
import re
from ._listing_util import details
from ._organizer_util import fetch
from ._platforms_util import client

SOURCE = {"id": "createwith", "name": "Create With", "url": "https://createwith.com/hackathons",
          "method": "scrape", "default_kind": "hackathon"}
BASE = "https://createwith.com"


def links(html):
    return list(dict.fromkeys(BASE + h for h in re.findall(r'href="(/event/[a-z0-9-]+)"', html)))


def cities(html):
    return list(dict.fromkeys(BASE + h for h in re.findall(r'href="(/hackathons/[a-z0-9-]+)"', html)))


def collect():
    with client() as c:
        first = fetch(c, SOURCE["url"]).text
        urls = links(first)
        for page in cities(first):
            urls += links(fetch(c, page).text)
    return details("createwith", urls)
