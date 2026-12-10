"""createwith.com, Internshala and dev.events, on pages saved 2026-12-10."""
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from hackfinder.collectors import createwith, devevents, internshala

PAGES = Path(__file__).parent / "fixtures" / "listings"
read = lambda name: (PAGES / name).read_text(encoding="utf-8")


def test_createwith_listing_links_and_cities():
    html = read("createwith_list.html")
    links = createwith.links(html)
    assert len(links) >= 20 and all(u.startswith("https://createwith.com/event/") for u in links)
    assert "https://createwith.com/hackathons/london" in createwith.cities(html)


def test_internshala_listing_skips_navigation():
    links = internshala.links(read("internshala_list.html"))
    assert len(links) >= 10
    assert not any(u.rstrip("/").rsplit("/", 1)[1] in internshala.NAV for u in links)


def test_internshala_event_page():
    from hackfinder.collectors._country_sites import parse_event, to_event
    url = "https://internshala.com/competitions/hacknexus-27-hackathon/"
    html = read("internshala_event.html")
    with patch("hackfinder.collectors._country_sites.current", return_value=True):
        event = to_event(parse_event(html), url, "internshala", None, html)
    assert event.title.startswith("HackNexus") and event.start.date().isoformat() == "2027-02-05"
    assert event.kind == "hackathon"


def test_devevents_keeps_only_hackathons():
    with patch("hackfinder.collectors._country_sites.current", return_value=True):
        events = devevents.parse(read("devevents_list.html"), devevents.SOURCE["url"])
    assert events and all(e.source == "devevents" for e in events)
    assert not any("Masterclass" in e.title for e in events)
    assert all(e.url.startswith("https://dev.events/") for e in events)


def test_createwith_sitemap_keeps_upcoming_hackathon_slugs():
    now = datetime(2026, 12, 10, tzinfo=timezone.utc)
    locs = ["https://createwith.com/event/manchester-hack-a-bot-2027-space-expedition-mar-2027",
            "https://createwith.com/event/cncf-meetup-agent-a-thon-jan-2027",
            "https://createwith.com/event/london-hackathon-mar-2026",
            "https://createwith.com/event/london-ai-conference-feb-2027",
            "https://createwith.com/blog/hackathon-tips-jan-2027"]
    assert createwith.from_sitemap(locs, now) == locs[:2]


def test_internshala_sitemap_recent_hackathon_posts():
    now = datetime(2026, 12, 10, tzinfo=timezone.utc)
    rows = [("https://internshala.com/competitions/great-indian-hackathon-2026/", "2026-11-30T10:00:00+00:00"),
            ("https://internshala.com/competitions/old-hackathon-2025/", "2026-01-01T10:00:00+00:00"),
            ("https://internshala.com/competitions/young-ceo-challenge-india/", "2026-12-10T12:40:13+00:00")]
    assert internshala.from_sitemap(rows, now) == [rows[0][0]]


def test_devhunt_itemlist_events():
    from hackfinder.collectors import devhunt
    html = ('<script type="application/ld+json">{"@graph":[{"@type":"ItemList","itemListElement":[{"@type":"ListItem","position":1,'
            '"item":{"@type":"Event","name":"Hack Brasil 2027","startDate":"2027-03-01","endDate":"2027-03-03",'
            '"location":{"@type":"Place","address":{"addressLocality":"Sao Paulo","addressCountry":"Brazil"}},"url":"https://hackbrasil.com/"}}]}]}</script>'
            '<a href="/hackathons/latin-america">x</a>')
    with patch("hackfinder.collectors._country_sites.current", return_value=True):
        events = devhunt.parse(html)
    assert [(e.title, e.url, e.location) for e in events] == [("Hack Brasil 2027", "https://hackbrasil.com/", "Sao Paulo, Brazil")]
    assert devhunt.pages(html) == ["https://devhunt.org/hackathons/latin-america"]


def test_allai_plausible_filter():
    from types import SimpleNamespace as N
    from hackfinder.collectors import allai
    now = datetime(2026, 12, 10, tzinfo=timezone.utc)
    d = lambda m, day: datetime(2027, m, day, tzinfo=timezone.utc)
    assert allai.plausible(N(title="AI Hack Day Melbourne", start=d(2, 19), end=d(2, 20)), now)
    assert not allai.plausible(N(title="LifeHacksHQ - AI Profits Club", start=d(1, 1), end=d(1, 2)), now)
    assert not allai.plausible(N(title="Hackathon: Open AI", start=datetime(2028, 8, 17, tzinfo=timezone.utc), end=None), now)
    assert not allai.plausible(N(title="Evergreen hackathon pass", start=d(1, 1), end=d(12, 1)), now)
    assert allai.from_sitemap(["https://allai.events/event/hack-northwest", "https://allai.events/event/ai-summit"]) == ["https://allai.events/event/hack-northwest"]
