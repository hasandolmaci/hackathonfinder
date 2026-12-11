"""Saved public responses for Task A, captured 2026-12-11. No network in tests."""
import json
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest
from hackfinder.collectors import luma, sprintd, twohero

FIX = Path(__file__).parent / "fixtures"


def read(cid, name):
    return (FIX / cid / name).read_text(encoding="utf-8")


def current(start, end):
    return (end or start) >= datetime(2026, 12, 11, tzinfo=timezone.utc)


def test_twohero_live_running_without_end():
    data = json.loads(read("twohero", "live_a.json"))
    with patch.object(twohero, "current", current):
        events = twohero.parse(data)
    assert {e.title for e in events} == {"Smart Åre Hackathon", "Diggibyte / Databricks Hackathon 2026"}
    running = next(e for e in events if "Databricks" in e.title)
    assert running.start == datetime(2026, 12, 1, 8, 30, tzinfo=timezone.utc)
    assert running.end is None and running.url.endswith("/databricks-ai-business-value-hackathon")
    assert all(e.kind == "hackathon" and e.classified_by == "source" for e in events)
    # A running flag never overrides a known past end, closed status or a draft.
    for row in data["programs"]:
        row["ends"] = "2000-01-01"
    with patch.object(twohero, "current", current):
        assert twohero.parse(data) == []


def test_twohero_running_requires_date_and_hackathon_kind():
    data = json.loads(read("twohero", "live_a.json"))
    row = next(r for r in data["programs"] if r["state"]["kind"] == "running")
    for change in [{"starts": None}, {"state": {"kind": "closed"}}, {"programKind": {"kind": "seminar"}}]:
        with patch.object(twohero, "current", current):
            assert twohero.parse(dict(data, programs=[dict(row, **change)])) == []


def test_sprintd_listing_and_dates():
    urls = sprintd.event_urls(read("sprintd", "events.html"))
    assert len(urls) == len(set(urls)) == 9  # Includes past cards; details decide expiry.
    with patch("hackfinder.collectors._country_sites.current", current):
        events = [e for slug in ["etherlaken-ai", "etherlaken-longevity", "etherlaken-tourism", "etherlaken-future-city"]
                  for e in sprintd.parse(read("sprintd", slug + ".html"), "https://app.sprintd.org/events/" + slug)]
    assert len(events) == 4
    event = events[0]
    # The source says 17:00 CET, i.e. 16:00 UTC (the CSV is an hour later).
    assert event.start == datetime(2027, 1, 22, 16, tzinfo=timezone.utc)
    assert event.end == datetime(2027, 1, 24, 14, tzinfo=timezone.utc)
    assert event.registration_deadline == datetime(2027, 1, 15, 22, 59, tzinfo=timezone.utc)
    assert event.location == "Interlaken, Switzerland" and event.country == "Switzerland"
    assert event.organizer == "sprintd" and event.signals["paid_entry"] is False
    assert all(e.kind == "hackathon" and e.format == "in-person" and e.url in urls for e in events)
    with patch("hackfinder.collectors._country_sites.current", current):
        assert sprintd.parse(read("sprintd", "hack-apertus-basel.html"), urls[4]) == []


def test_sprintd_cancelled_missing_schema_and_empty_listing():
    html = read("sprintd", "etherlaken-ai.html").replace("EventScheduled", "EventCancelled")
    assert sprintd.parse(html, "https://app.sprintd.org/events/etherlaken-ai") == []
    for fn, args in [(sprintd.parse, ("<html></html>", sprintd.SOURCE["url"])),
                     (sprintd.event_urls, ("<html></html>",))]:
        with pytest.raises(RuntimeError):
            fn(*args)
    assert sprintd.event_urls("<main>No upcoming sprints</main>") == []


def test_sprintd_collects_every_card_with_polite_fetch():
    listing = read("sprintd", "events.html")
    urls = sprintd.event_urls(listing)
    detail = read("sprintd", "etherlaken-ai.html")
    seen = []
    def respond(request):
        seen.append(str(request.url))
        return httpx.Response(200, text="User-agent: *\nAllow: /" if request.url.path == "/robots.txt"
                              else listing if request.url.path == "/events" else detail)
    with patch.object(sprintd, "client", lambda: httpx.Client(transport=httpx.MockTransport(respond))), \
            patch.object(sprintd.time, "sleep"), patch("hackfinder.collectors._organizer_util.time.sleep"), \
            patch("hackfinder.collectors._country_sites.current", current):
        events = sprintd.collect()
    assert len(events) == 9 and all(url in seen for url in urls)
    assert seen.count("https://app.sprintd.org/robots.txt") == 1


def test_magicball_existing_luma_parser_covers_four_titles():
    # Magicball is a Luma calendar, so no separate collector is needed.
    data = json.loads(read("magicball", "calendar.json"))
    assert len(data["entries"]) == 19 and data["has_more"] is False
    for row in data["entries"]:
        row["event"]["start_at"] = row["event"]["start_at"].replace("2026-", "2098-")
        row["event"]["end_at"] = row["event"]["end_at"].replace("2026-", "2098-")
    events = [luma._event(row) for row in data["entries"]]
    assert len([e for e in events if e]) == 19
    for host in ["Observal", "Scoutflo", "PipesHub", "Bolna"]:
        event = next(e for e in events if e.title.endswith("Hack Hour by " + host))
        assert event.signals["calendar_id"] == "cal-YsGACKB4XWwUMCs"
        assert event.url.startswith("https://luma.com/MBsummit-")
        assert event.format == "in-person" and event.start.year == 2098
