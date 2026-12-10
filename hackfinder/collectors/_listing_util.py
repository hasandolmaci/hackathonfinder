"""Aggregators that list hackathons on HTML pages and publish schema.org Event JSON-LD per event."""
import logging
import re

from ._country_sites import parse_event, to_event
from ._organizer_util import fetch
from ._platforms_util import client

LOG = logging.getLogger(__name__)
# Names that read as a hackathon (not "hacker(s)" meetups or conferences).
HACK = re.compile(r"\bhack(?!ers?\b)|buildathon|\bbuild[- ]?day\b|\bgame[ -]?jam\b|\bctf\b|codeathon|datathon|ideathon|makeathon", re.I)


def details(source, urls, limit=250):
    """Fetch each event page and keep upcoming events from its Event JSON-LD."""
    events, c = {}, client()
    with c:
        for url in list(dict.fromkeys(urls))[:limit]:
            try:
                html = fetch(c, url).text
            except RuntimeError:
                raise
            except Exception as exc:  # one broken page is skipped
                LOG.warning("%s: skipping %s (%s)", source, url, type(exc).__name__)
                continue
            node = parse_event(html)
            event = to_event(node, url, source, None, html) if node else None
            if event and re.search(r"\b(?:postponed|cancell?ed|uitgesteld|abgesagt)\b", event.title or "", re.I):
                event = None  # organizers often mark it only in the name
            if event:
                parts = [x.strip() for x in (event.location or "").split(",")]
                if len(parts) == 2 and parts[0] == parts[1]:  # "India, India" when locality is the country
                    event.location = parts[0]
                events.setdefault(event.url, event)
    if len(urls) > limit:
        LOG.warning("%s: reached %d event pages", source, limit)
    return list(events.values())


def sitemap_rows(c, url):
    """(loc, lastmod or None) from one sitemap; nested sitemap indexes are expanded one level."""
    from ._organizer_util import fetch
    text = fetch(c, url).text
    rows = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>(?:\s*<lastmod>\s*([^<\s]+)\s*</lastmod>)?", text)
    if "<sitemapindex" in text:
        return [r for loc, _ in rows for r in sitemap_rows(c, loc)]
    return [(loc, mod or None) for loc, mod in rows]
