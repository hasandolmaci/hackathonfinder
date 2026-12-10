"""Public social posts discover links; only the linked event page supplies event data.

Site adapters yield Post records from at most ten listing pages. run() opens both
listings and event pages through cdp_page; adapters must never fetch independently.
Only the post URL survives into Event.signals, not authors or post text.
"""
from __future__ import annotations

import ipaddress
import json
import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from html import unescape
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

from selectolax.lexbor import LexborHTMLParser as HTMLParser

from hackfinder.models import Event
from ._vertical_util import dt, schema_event

MAX_PAGES = 10
MAX_LINKS = 60
GAP = 1.5
LOG = logging.getLogger(__name__)
SOCIAL_HOSTS = (
    "reddit.com", "redd.it", "x.com", "twitter.com", "instagram.com",
    "bsky.app", "mastodon.social", "fosstodon.org", "t.me", "telegram.me",
    "news.ycombinator.com", "threads.com", "threads.net", "facebook.com",
    "linkedin.com", "youtube.com", "youtu.be", "discord.com", "discord.gg",
)
TRACKING = {"fbclid", "gclid", "dclid", "msclkid", "igshid", "mc_cid", "mc_eid",
            "ref", "ref_src", "ref_url", "source", "trk", "trackingid", "si"}
TOPIC = re.compile(r"\bhackathons?\b|\bgame[ -]?jams?\b|\bctf\b|capture[ -]the[ -]flag|\bcoding competition\b", re.I)


def now_utc():
    return datetime.now(timezone.utc)


def host_is(host, domain):
    return host == domain or host.endswith("." + domain)


def clean_url(value, base=""):
    """Absolute public HTTP(S) URL, without fragments or known tracking keys.

    Preserve functional query arguments (including event IDs). Do not unwrap
    redirect parameters: a browser navigation establishes the actual destination.
    """
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parts = urlsplit(urljoin(base, unescape(value.strip())))
        host = (parts.hostname or "").lower().rstrip(".")
        port = parts.port
        if parts.scheme not in ("http", "https") or not host or parts.username or parts.password:
            return None
        if "." not in host or host.endswith((".local", ".localhost", ".internal")):
            return None
        try:
            if not ipaddress.ip_address(host).is_global:
                return None
        except ValueError:
            pass
        authority = host if port in (None, 80 if parts.scheme == "http" else 443) else f"{host}:{port}"
        query = urlencode([(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                           if not k.lower().startswith("utm_") and k.lower() not in TRACKING])
        return urlunsplit((parts.scheme, authority, parts.path or "/", query, ""))
    except ValueError:
        return None


def outbound_links(text="", html="", urls=(), base="", social_hosts=()):
    """Extract anchor hrefs, explicit API links and bare links, in source order."""
    candidates = list(urls)
    if html:
        tree = HTMLParser(html)
        candidates.extend(n.attributes.get("href", "") for n in tree.css("a[href]"))
        text += " " + tree.text()
    candidates.extend(re.findall(r"https?://[^\s<>\"']+", unescape(text)))
    result = []
    for candidate in candidates:
        # Bare links in prose often end with sentence punctuation or Markdown ).
        url = clean_url(candidate.rstrip(".,;!)]}"), base) if isinstance(candidate, str) else None
        if not url:
            continue
        host = urlsplit(url).hostname
        if any(host_is(host, domain) for domain in (*SOCIAL_HOSTS, *social_hosts)):
            continue
        if re.search(r"\.(?:png|jpe?g|gif|webp|svg|mp4|pdf|zip)$", urlsplit(url).path, re.I):
            continue
        if url not in result:
            result.append(url)
    return tuple(result)


@dataclass(frozen=True)
class Post:
    url: str
    published: datetime
    links: tuple[str, ...]


def recent(value, now=None):
    stamp = dt(value)
    current = dt(now) if now is not None else now_utc()
    return stamp is not None and current - timedelta(days=30) <= stamp <= current


def post(url, published, *, text="", html="", urls=(), base="", social_hosts=(), now=None):
    """Build a minimal post record. Unknown dates and linkless posts are rejected."""
    social_url = clean_url(url, base)
    links = outbound_links(text, html, urls, base, social_hosts)
    if not social_url or not links or not recent(published, now):
        return None
    return Post(social_url, dt(published), links)


def kind_for(title, raw=None):
    evidence = title + " " + str((raw or {}).get("@type", ""))
    if re.search(r"\bgame[ -]?jam\b", evidence, re.I):
        return "game_jam"
    if re.search(r"\bctf\b|capture[ -]the[ -]flag", evidence, re.I):
        return "ctf"
    if re.search(r"\bhackathon\b", evidence, re.I):
        return "hackathon"
    return "unknown"


def platform_event(url):
    """Allow event-detail routes, never platform home/search/profile pages."""
    parts = urlsplit(url)
    host, path = parts.hostname or "", parts.path.rstrip("/")
    rules = {
        "devfolio.co": r"^(?:/overview)?$",  # event-name.devfolio.co
        "unstop.com": r"^/(?:hackathons|competitions)/[^/]+$",
        "eventbrite.com": r"^/e/[^/]+$",
        "mlh.com": r"^/[^/]+/events/[^/]+$|^/events/[^/]+$",
        "mlh.io": r"^/[^/]+/events/[^/]+$|^/events/[^/]+$",
        "dorahacks.io": r"^/hackathon/[^/]+(?:/[^/]+)?$",
        "taikai.network": r"^/[^/]+/hackathons/[^/]+(?:/[^/]+)?$",
        "itch.io": r"^/jam/[^/]+$",
        "ctftime.org": r"^/event/\d+$",
        "kaggle.com": r"^/competitions/[^/]+$",
        "hackerearth.com": r"^/(?:challenges/[^/]+/[^/]+|[^/]+)$",
        "meetup.com": r"^/[^/]+/events/[^/]+$",
    }
    if host_is(host, "devpost.com"):
        return host not in ("devpost.com", "www.devpost.com", "secure.devpost.com") and path in ("", "/overview")
    if host in ("luma.com", "www.luma.com", "lu.ma", "www.lu.ma"):
        return bool(re.fullmatch(r"/[^/]+", path)) and path.lower() not in (
            "/discover", "/search", "/signin", "/login", "/create", "/home", "/calendar")
    # Eventbrite also serves country domains.
    if re.fullmatch(r"(?:www\.)?eventbrite\.(?:com|co\.uk|de|fr|ca|com\.au|nl|es|it)", host):
        return bool(re.match(r"^/e/[^/]+$", path))
    for domain, pattern in rules.items():
        if host_is(host, domain):
            if domain == "devfolio.co" and host in (domain, "www." + domain):
                return False
            return bool(re.match(pattern, path))
    return False


def _same_page(left, right):
    a, b = urlsplit(left), urlsplit(right)
    return (a.hostname.removeprefix("www."), a.path.rstrip("/"), a.query) == (
        b.hostname.removeprefix("www."), b.path.rstrip("/"), b.query)


def _schema_roots(value):
    # Deliberately do not recurse into ItemList, related events or organizer data.
    if isinstance(value, list):
        for item in value:
            yield from _schema_roots(item)
    elif isinstance(value, dict):
        yield value
        yield from _schema_roots(value.get("@graph", []))


def parse_event(html, page_url, source, social_url, now=None):
    """Resolve one detail page. Dates must come from event-specific fields.

    Schema dates are checked here against an injectable clock, then restored after
    schema_event builds the remaining fields (its own clock isn't injectable).
    No article publish dates, arbitrary page years or social-post dates are used.
    """
    current = dt(now) if now is not None else now_utc()
    canonical = clean_url(page_url)
    if not canonical:
        return None
    tree = HTMLParser(html)
    tag = tree.css_first('link[rel="canonical"]')
    claimed = clean_url(tag.attributes.get("href"), canonical) if tag else None
    if claimed and urlsplit(claimed).hostname.removeprefix("www.") == urlsplit(canonical).hostname.removeprefix("www."):
        canonical = claimed
    for script in tree.css('script[type="application/ld+json"]'):
        try:
            roots = _schema_roots(json.loads(script.text()))
            for raw in roots:
                types = raw.get("@type", [])
                types = types if isinstance(types, list) else [types]
                if not any(isinstance(t, str) and (t.endswith("Event") or t in ("Hackathon", "Festival"))
                           for t in types):
                    continue
                title = raw.get("name")
                if not isinstance(title, str) or not title.strip():
                    continue
                identity = clean_url(raw.get("url") or canonical, canonical)
                if not identity or not _same_page(identity, canonical):
                    continue
                if "EventCancelled" in str(raw.get("eventStatus", "")):
                    return None
                start, end = dt(raw.get("startDate")), dt(raw.get("endDate"))
                if not (end or start) or (end or start) < current or (start and end and end < start):
                    continue
                normalized = dict(raw, url=canonical, startDate=None, endDate=None)
                # Hackathon is used by some publishers as an Event subtype.
                normalized["@type"] = "Event"
                event = schema_event(normalized, source, canonical, kind_for(title, raw))
                if event:
                    event.start, event.end = start, end
                    event.signals = {"social_url": social_url}
                    return event
        except (ValueError, TypeError, AttributeError):
            continue
    if not platform_event(canonical):
        return None

    def field(selector):
        node = tree.css_first(selector)
        return (node.attributes.get("content") or node.attributes.get("datetime") or node.text()).strip() if node else None

    title = field('meta[property="og:title"]') or field("h1")
    start = dt(field('[itemprop="startDate"], meta[property="event:start_time"], meta[property="event:start_date"]'))
    end = dt(field('[itemprop="endDate"], meta[property="event:end_time"], meta[property="event:end_date"]'))
    if not title or not (end or start) or (end or start) < current or (start and end and end < start):
        return None
    kind = kind_for(title)
    return Event(source=source, url=canonical, title=title, start=start, end=end,
                 kind=kind, confidence=0.9 if kind != "unknown" else 0,
                 classified_by="source" if kind != "unknown" else "none",
                 signals={"social_url": social_url})


class FetchError(RuntimeError):
    """A broken destination may be skipped; login walls/challenges may not."""


class Browser:
    """One fetching method, including JSON: navigate and read the browser DOM."""
    def __init__(self, page, site):
        self.page, self.site = page, site
        self.last_hit = {}

    def get(self, url, *, json_body=False):
        host = urlsplit(url).hostname
        pause = self.last_hit.get(host, 0) + GAP - time.monotonic()
        if pause > 0:
            time.sleep(pause)
        try:
            response = self.page.goto(url, wait_until="domcontentloaded", timeout=20000)
            self.page.wait_for_selector("body", timeout=8000)
            body = self.page.locator("body").inner_text(timeout=8000)
            data = None
            if json_body:
                try:
                    data = json.loads(body)
                except ValueError:
                    pass
            lower = body.lower()
            blocked = response and response.status in (401, 403, 429)
            # A post can discuss login or CAPTCHA; those words inside a valid
            # JSON feed are not themselves a challenge to this visitor.
            blocked = blocked or (data is None and any(s in lower for s in (
                "verify you are human", "checking your browser", "access denied", "just a moment...",
                "complete the captcha", "you've been blocked", "log in to continue", "login required",
                "sign in to continue", "log in to see", "sign up to see")))
            blocked = blocked or bool(re.search(r"/(?:login|signin|i/flow/login|accounts/login)(?:[/?]|$)", self.page.url))
            if data is None and any(node.is_visible() for node in self.page.locator('iframe[src*="captcha"]').all()):
                blocked = True
            if blocked:
                raise RuntimeError(f"blocked: {self.site} requires login")
            if response and response.status >= 400:
                raise FetchError(f"HTTP {response.status} at {host}")
            if json_body:
                if data is None:
                    raise FetchError(f"expected public JSON at {host}") from None
                return data
            return self.page.content()
        finally:
            self.last_hit[host] = time.monotonic()
            self.last_hit[urlsplit(self.page.url).hostname] = time.monotonic()


def paginate(browser, initial_url, parse, *, now=None, json_body=True):
    """parse(payload, URL, now) -> (posts, next URL); stop repeated pages/cursors."""
    current = dt(now) if now is not None else now_utc()
    url, visited, seen_posts = initial_url, set(), set()
    for _ in range(MAX_PAGES):
        if not url or url in visited:
            return
        visited.add(url)
        payload = browser.get(url, json_body=json_body)
        rows, next_url = parse(payload, url, current)
        for row in rows:
            if row.url not in seen_posts and recent(row.published, current):
                seen_posts.add(row.url)
                yield row
        # A page may contain only linkless posts; adapters decide exhaustion.
        url = next_url
    if url and url not in visited:
        LOG.warning("%s: reached %d listing pages", browser.site, MAX_PAGES)


def resolve(browser, posts, source, *, now=None):
    """Deduplicate outbound URLs before visiting; hard limit of 60 destinations."""
    from playwright.sync_api import Error as BrowserError
    current = dt(now) if now is not None else now_utc()
    seen, events = set(), {}
    for row in posts:
        if not recent(row.published, current):
            continue
        for link in row.links:
            url = clean_url(link)
            if not url or url in seen:
                continue
            if len(seen) >= MAX_LINKS:
                LOG.warning("%s: reached %d linked pages", source, MAX_LINKS)
                return list(events.values())
            seen.add(url)
            try:
                html = browser.get(url)
            # A wall on a linked third-party page says nothing about the social site
            # itself; only listing pages (paginate/listings) may abort the crawl.
            except (FetchError, BrowserError, RuntimeError) as exc:
                LOG.warning("%s: skipping unavailable destination on %s (%s)", source,
                            urlsplit(url).hostname, type(exc).__name__)
                continue
            event = parse_event(html, browser.page.url, source, row.url, current)
            if event:
                events.setdefault(event.url, event)
    return list(events.values())


def run(source, listings, *, now=None):
    """Adapter _collect() entry: listings(browser, now) yields recent Post records."""
    from hackfinder.browser import cdp_page
    current = dt(now) if now is not None else now_utc()
    with cdp_page() as page:
        browser = Browser(page, source)
        # Finish listings before event navigation so adapters can safely inspect
        # response pagination/DOM state immediately after each listing fetch.
        posts = list(listings(browser, current))
        return resolve(browser, posts, source, now=current)


def config():
    from pathlib import Path
    return json.loads(Path(__file__).with_name("social_sources.json").read_text(encoding="utf-8"))


def guarded(site, items, fetch):
    """Yield fetch(item) for each listing; one walled account or page is skipped.
    Raise only when no listing produced anything, so a site-wide block still reaches the worker."""
    produced, last = 0, None
    for item in items:
        try:
            for row in fetch(item):
                produced += 1
                yield row
        except (RuntimeError, FetchError) as exc:
            LOG.warning("%s: listing %s skipped (%s)", site, item, exc)
            last = exc
    if not produced and last:
        raise last
