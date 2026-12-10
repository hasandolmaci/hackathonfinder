"""Offline, fixed-clock checks for social discovery's shared event resolver.

Fixtures are small synthetic examples, not evidence of live site feasibility.
"""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from hackfinder.collectors import _social_util as social

FIX = Path(__file__).parent / "fixtures" / "social"
NOW = datetime(2035, 12, 10, 12, tzinfo=timezone.utc)
EVENT_URL = "https://events.example.org/winter-hack"
POST_URL = "https://news.ycombinator.com/item?id=123"


def fixture(name):
    return (FIX / name).read_text(encoding="utf-8")


def schema_page(**overrides):
    raw = {"@type": "Event", "name": "Winter Hackathon", "url": EVENT_URL,
           "startDate": "2035-12-20T10:00:00Z"}
    raw.update(overrides)
    return '<script type="application/ld+json">' + json.dumps(raw) + "</script>"


def parse(html, url=EVENT_URL, now=NOW):
    return social.parse_event(html, url, "hackernews", POST_URL, now)


def test_schema_fixture_and_provenance():
    event = parse(fixture("event.html"), EVENT_URL + "?utm_source=feed#signup")
    assert event.source == "hackernews"
    assert event.url == EVENT_URL
    assert event.title == "Winter Hackathon" and event.kind == "hackathon"
    assert event.start == datetime(2035, 12, 20, 8, tzinfo=timezone.utc)
    assert event.end == datetime(2035, 12, 22, 16, tzinfo=timezone.utc)
    assert event.format == "online"
    assert event.signals == {"social_url": POST_URL}
    assert event.organizer is None


@pytest.mark.parametrize("overrides", [
    {"startDate": None}, {"startDate": "invalid"}, {"startDate": "2035-12-01"},
    {"eventStatus": "https://schema.org/EventCancelled"},
    {"endDate": "2035-12-19"}, {"name": ""}, {"@type": "Article"},
    {"url": "https://events.example.org/another-event"},
])
def test_reject_non_events_or_bad_dates(overrides):
    assert parse(schema_page(**overrides)) is None


def test_clock_is_injectable_even_before_actual_today():
    html = schema_page(startDate="2001-02-01")
    assert parse(html, now=datetime(2001, 1, 1, tzinfo=timezone.utc))
    assert parse(html, now=NOW) is None


def test_ongoing_and_end_only():
    assert parse(schema_page(startDate="2035-12-01", endDate="2035-12-11"))
    assert parse(schema_page(startDate=None, endDate="2035-12-11"))


def test_no_listing_or_article_date_inference():
    item = {"@type": "Event", "name": "Winter Hackathon", "url": EVENT_URL, "startDate": "2035-12-20"}
    listing = '<script type="application/ld+json">' + json.dumps({"@type": "ItemList", "itemListElement": [item]}) + "</script>"
    assert parse(listing) is None
    assert parse('<h1>Hackathon announcement</h1><time datetime="2035-12-20">December 20</time>') is None
    assert parse('<h1>Hackathon</h1><meta property="article:published_time" content="2035-12-20">',
                 "https://winter.devpost.com/") is None


def test_missing_schema_url_uses_opened_page():
    assert parse(schema_page(url=None)).url == EVENT_URL


def test_unrelated_canonical_is_not_followed():
    html = '<link rel="canonical" href="https://unrelated.example.com/">' + schema_page()
    assert parse(html).url == EVENT_URL


@pytest.mark.parametrize("title,kind", [
    ("Winter Hackathon", "hackathon"), ("Winter Game Jam", "game_jam"),
    ("Winter CTF", "ctf"), ("Capture the Flag", "ctf"),
    ("Student Competition", "unknown"), ("Hacker community gathering", "unknown"),
])
def test_conservative_classification(title, kind):
    assert parse(schema_page(name=title)).kind == kind


def test_schema_type_classification():
    assert parse(schema_page(name="Winter Build", **{"@type": "Hackathon"})).kind == "hackathon"


def test_platform_evidence_required():
    html = fixture("platform.html")
    event = parse(html, "https://itch.io/jam/winter")
    assert event and event.kind == "game_jam"
    assert parse(html, EVENT_URL) is None
    assert parse(html, "https://itch.io/jams") is None
    assert parse(html.replace("2035-12-", "2000-12-"), "https://itch.io/jam/winter") is None


@pytest.mark.parametrize("url", [
    "https://winter.devpost.com/", "https://winter.devfolio.co/", "https://unstop.com/hackathons/winter-123",
    "https://luma.com/winter", "https://lu.ma/winter", "https://eventbrite.co.uk/e/winter-123",
    "https://mlh.com/events/winter", "https://dorahacks.io/hackathon/winter/detail",
    "https://taikai.network/org/hackathons/winter", "https://itch.io/jam/winter",
    "https://ctftime.org/event/123", "https://kaggle.com/competitions/winter",
    "https://hackerearth.com/challenges/hackathon/winter/", "https://meetup.com/group/events/123/",
])
def test_known_platform_detail_routes(url):
    assert social.platform_event(url)


@pytest.mark.parametrize("url", [
    "https://devpost.com/hackathons", "https://devfolio.co/", "https://luma.com/discover",
    "https://kaggle.com/competitions", "https://devpost.com.evil.example.com/",
    "https://meetup.com/group/", "https://itch.io/jams",
])
def test_platform_listings_not_events(url):
    assert not social.platform_event(url)


def test_extract_and_clean_links():
    assert social.outbound_links(html=fixture("post.html")) == (EVENT_URL,)
    assert social.outbound_links(text=f"Join ({EVENT_URL}?utm_medium=post).") == (EVENT_URL,)
    assert social.clean_url("https://EXAMPLE.org/e?id=123&utm_source=x&fbclid=z#register") == "https://example.org/e?id=123"
    assert social.outbound_links(urls=[EVENT_URL, EVENT_URL + "?utm_source=x"]) == (EVENT_URL,)
    assert social.outbound_links(html='<a href="/winter">Join</a>', base="https://events.example.org/") == ("https://events.example.org/winter",)


@pytest.mark.parametrize("url", ["javascript:alert(1)", "mailto:x@example.org", "https://localhost/",
                                  "http://127.0.0.1/", "http://192.168.1.1/", "https://user:pass@example.org/", "https://example.org:bad/"])
def test_non_public_links_rejected(url):
    assert social.clean_url(url) is None


def test_post_minimization_and_time_window():
    row = social.post(POST_URL, NOW, text="Join a hackathon", html=fixture("post.html"), now=NOW)
    assert row.links == (EVENT_URL,)
    assert set(vars(row)) == {"url", "published", "links"}
    for stamp in (None, "invalid", NOW - timedelta(days=30, seconds=1), NOW + timedelta(seconds=1)):
        assert social.post(POST_URL, stamp, urls=[EVENT_URL], now=NOW) is None
    assert social.post(POST_URL, NOW - timedelta(days=30), urls=[EVENT_URL], now=NOW)
    assert social.post(POST_URL, NOW, text="No outbound link", now=NOW) is None


class FakeBrowser:
    site = "hackernews"

    def __init__(self, html="", error=None):
        self.html, self.error = html, error
        self.calls = []
        self.page = SimpleNamespace(url="")

    def get(self, url, **kwargs):
        self.calls.append(url)
        self.page.url = url
        if self.error:
            raise self.error
        return self.html


def test_resolution_deduplicates_before_fetch_and_has_hard_cap():
    browser = FakeBrowser()
    links = tuple(f"https://events.example.org/{i}" for i in range(70))
    rows = [social.Post(POST_URL, NOW, links + links)]
    assert social.resolve(browser, rows, "hackernews", now=NOW) == []
    assert len(browser.calls) == social.MAX_LINKS
    assert len(set(browser.calls)) == social.MAX_LINKS


def test_resolution_keeps_only_events_and_social_provenance():
    browser = FakeBrowser(fixture("event.html"))
    row = social.Post(POST_URL, NOW, (EVENT_URL, EVENT_URL + "?utm_source=duplicate"))
    events = social.resolve(browser, [row], "hackernews", now=NOW)
    assert len(browser.calls) == len(events) == 1
    assert events[0].signals == {"social_url": POST_URL}
    browser.calls.clear()
    assert social.resolve(browser, [social.Post(POST_URL, NOW - timedelta(days=31), row.links)], "hackernews", now=NOW) == []
    assert browser.calls == []


def test_blocked_or_broken_destination_is_skipped():
    row = social.Post(POST_URL, NOW, (EVENT_URL,))
    assert social.resolve(FakeBrowser(error=RuntimeError("blocked: hackernews requires login")), [row], "hackernews", now=NOW) == []
    assert social.resolve(FakeBrowser(error=social.FetchError("HTTP 404")), [row], "hackernews", now=NOW) == []


def test_pagination_cap_and_repeated_cursor():
    browser = FakeBrowser()
    def next_page(payload, url, now):
        index = int(url.rsplit("/", 1)[1])
        return [], f"https://social.example.org/{index + 1}"
    assert list(social.paginate(browser, "https://social.example.org/0", next_page, now=NOW)) == []
    assert len(browser.calls) == 10
    browser.calls.clear()
    assert list(social.paginate(browser, EVENT_URL, lambda payload, url, now: ([], url), now=NOW)) == []
    assert browser.calls == [EVENT_URL]


def test_pagination_keeps_going_through_linkless_pages():
    browser = FakeBrowser()
    row = social.Post(POST_URL, NOW, (EVENT_URL,))
    def parse_page(payload, url, now):
        return ([], EVENT_URL + "/next") if url == EVENT_URL else ([row, row], None)
    assert list(social.paginate(browser, EVENT_URL, parse_page, now=NOW)) == [row]
    assert len(browser.calls) == 2


class FakePage:
    def __init__(self, body="{}", status=200, redirect=None):
        self.body, self.status, self.redirect = body, status, redirect
        self.url = "about:blank"

    def goto(self, url, **kwargs):
        self.url = self.redirect or url
        return SimpleNamespace(status=self.status)

    def wait_for_selector(self, *args, **kwargs):
        pass

    def locator(self, selector):
        return SimpleNamespace(inner_text=lambda **kwargs: self.body, all=lambda: [])

    def content(self):
        return self.body


@pytest.mark.parametrize("page", [FakePage("Verify you are human"), FakePage(status=403),
                                  FakePage("Log in to continue"), FakePage(redirect="https://x.com/i/flow/login")])
def test_login_and_challenges_raise_exact_error(page):
    with pytest.raises(RuntimeError, match="^blocked: xcom requires login$"):
        social.Browser(page, "xcom").get("https://x.com/search")


def test_json_posts_mentioning_login_are_not_login_walls():
    payload = {"posts": [{"text": "Log in to continue is the error I see"}]}
    assert social.Browser(FakePage(json.dumps(payload)), "test").get(EVENT_URL, json_body=True) == payload


def test_browser_paces_same_host(monkeypatch):
    clock = [100.0]
    waits = []
    monkeypatch.setattr(social.time, "monotonic", lambda: clock[0])
    def sleep(duration):
        waits.append(duration)
        clock[0] += duration
    monkeypatch.setattr(social.time, "sleep", sleep)
    browser = social.Browser(FakePage(), "test")
    browser.get(EVENT_URL)
    browser.get(EVENT_URL + "/next")
    browser.get("https://another.example.org/")
    assert waits == [1.5]
