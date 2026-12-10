"""MLH's public season pages. The Inertia JSON lists only the first 24 upcoming events (filters are
ignored by the server), so the season's public Markdown table is read as well: every upcoming row
whose slug is not in the JSON is kept, with its organizer website taken from the event's own public
.md page (one polite request per event). No HTML scraping, no browser required."""
import re
import time
from datetime import datetime, timezone
from urllib.parse import urljoin, urlsplit

import httpx

from hackfinder.models import Event
from ._mlh_taikai_util import client, check_robots, json_response, date, upcoming

SOURCE = dict(id='mlh', name='Major League Hacking', url='https://www.mlh.com/seasons/2027/events', method='api', default_kind='hackathon')
MONTHS = {m: i for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], 1)}
# | [Name](https://www.mlh.com/events/<slug>.md) | Feb 5 – 7, 2027 | Athens , Georgia | In Person |
ROW = re.compile(r'^\|\s*\[([^\]]+)\]\((https://www\.mlh\.com/events/([a-z0-9-]+)\.md)\)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*([^|]+?)\s*\|', re.M)
# "Feb 5 – 7, 2027", "Nov 29 – Dec 2, 2026", "Feb 20, 2027"
DATES = re.compile(r'([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:\s*[-–—]\s*(?:([A-Za-z]{3})[a-z]*\.?\s+)?(\d{1,2}))?,?\s*(\d{4})')
FORMATS = {'in person': 'in-person', 'hybrid (in person)': 'hybrid', 'hybrid': 'hybrid', 'digital': 'online', 'online': 'online', 'virtual': 'online'}


def table_rows(markdown):
    """Season table rows as dicts. Pure."""
    return [dict(name=m[0].strip(), slug=m[2], dates=m[3], location=m[4], fmt=m[5].strip()) for m in ROW.findall(markdown)]


def table_dates(text):
    """(start, end) in UTC midnight for a table date cell; (None, None) when unreadable. Pure."""
    m = DATES.search(text or '')
    if not m or m[1].lower() not in MONTHS:
        return None, None
    year = int(m[5])
    first = MONTHS[m[1].lower()]
    last = MONTHS.get(m[3].lower(), first) if m[3] else first
    start = datetime(year - (last < first), first, int(m[2]), tzinfo=timezone.utc)  # Dec 30 - Jan 2 crosses a year
    end = datetime(year, last, int(m[4] or m[2]), tzinfo=timezone.utc)
    return start, end


def website(text, source_url):
    """First non-MLH link in an event's markdown page (its registration website). Pure."""
    for url in re.findall(r'\]\((https?://[^)\s]+)\)', text or ''):
        if urlsplit(url).netloc.lower().endswith('mlh.com') or 'prize' in url.lower():
            continue
        return url
    return None


def collect() -> list[Event]:
    # A season runs Aug-Jul and is named for the year it ends in: read the
    # current and the next ones. A season that does not exist yet is a 404.
    year = datetime.now(timezone.utc).year
    rows, seen, json_slugs, table = [], set(), set(), []
    with client() as c:
        check_robots(c, SOURCE['url'])
        headers = {'X-Inertia': 'true', 'Accept': 'application/json'}
        for season in (year, year + 1, year + 2):
            url = SOURCE['url'].replace('/2027/', f'/{season}/')
            r = c.get(url, headers=headers)
            # Inertia tells clients the current deployment version in its 409 response.
            if r.status_code == 409 and r.headers.get('x-inertia-version'):
                headers['X-Inertia-Version'] = r.headers['x-inertia-version']
                r = c.get(url, headers=headers)
            if r.status_code == 404:
                continue
            props = json_response(r)['props']
            if 'upcomingEvents' not in props:
                raise RuntimeError('MLH listing schema changed: missing upcomingEvents')
            for row in props['upcomingEvents']:
                json_slugs.add(row.get('slug'))
                if row['id'] not in seen:
                    seen.add(row['id'])
                    rows.append(row)
            md = c.get(url + '.md')
            if md.status_code == 200:
                table += table_rows(md.text)
        extra = []
        for row in table:
            if row['slug'] in json_slugs or row['slug'] in {x['slug'] for x in extra}:
                continue
            start, end = table_dates(row['dates'])
            if start and upcoming(start, end):
                extra.append(dict(row, start=start, end=end))
        for row in extra:
            time.sleep(1.1)
            try:
                page = c.get(f"https://www.mlh.com/events/{row['slug']}.md")
                row['website'] = website(page.text, SOURCE['url']) if page.status_code == 200 else None
            except RuntimeError:
                raise
            except httpx.HTTPError:
                row['website'] = None
    result = []
    for row in rows:
        start, end = date(row.get('startsAt')), date(row.get('endsAt'))
        if not upcoming(start, end):
            continue
        fmt = {'physical':'in-person', 'digital':'online', 'virtual':'online', 'online':'online', 'hybrid':'hybrid'}.get(row.get('formatType'), 'unknown')
        custom = row.get('customFields') or {}
        tags = ['student'] + [str(t).lower() for t in custom.get('hackathon_focus', [])]
        if any('High School' in t for t in custom.get('underserved_types', [])):
            tags.append('high-school')
        result.append(Event(source='mlh', source_id=row['id'], title=row['name'].strip(),
            url=urljoin(SOURCE['url'], row.get('websiteUrl') or row['url']), start=start, end=end,
            format=fmt, location=row.get('location') if fmt != 'online' else None,
            country=(row.get('venueAddress') or {}).get('country'), image=row.get('backgroundUrl'),
            organizer=row.get('organizationName'), tags=tags, signals={'mlh_member': True}, kind='hackathon', confidence=0.9, classified_by='source'))
    for row in extra:
        fmt = FORMATS.get(row['fmt'].lower(), 'unknown')
        result.append(Event(source='mlh', source_id=row['slug'], title=row['name'],
            url=row.get('website') or f"https://www.mlh.com/events/{row['slug']}", start=row['start'], end=row['end'],
            format=fmt, location=(row['location'] or None) if fmt != 'online' else None,
            tags=['student'], signals={'mlh_member': True}, kind='hackathon', confidence=0.9, classified_by='source'))
    return result
