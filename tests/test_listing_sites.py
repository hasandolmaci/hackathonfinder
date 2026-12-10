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
