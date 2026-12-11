"""Offline regressions for the current BuilderBase API and national/Luma discovery gaps."""
import copy
import json
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

from hackfinder.collectors import builderbase as b, eventbrite as e, luma as l

FIX = Path(__file__).parent / "fixtures"


def data(name):
    return json.loads((FIX / name).read_text(encoding="utf-8"))


def test_builderbase_current_public_api():
    listing = data("builderbase/gap_b_listing.json")
    detail = data("builderbase/gap_b_detail.json")
    rows = listing["data"]["events"]
    calls = []

    def respond(request):
        calls.append(request)
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        if request.url.path == "/hosting/public/events":
            assert request.url.params["source"] == "native"
            assert request.url.params["status"] == "active"
            cursor = request.url.params.get("cursor")
            page = rows[:2] if not cursor else rows[1:]
            return httpx.Response(200, json={"data": {"events": page, "next_cursor": "second" if not cursor else "third"}})
        row = next(r for r in rows if request.url.path.endswith("/" + r["slug"]))
        record = detail["data"]["super_event"] if row["slug"] == "gaia-ai-co-creating-sophia" else row
        return httpx.Response(200, json={"data": {"super_event": record}})

    with patch.object(b, "client", return_value=httpx.Client(transport=httpx.MockTransport(respond))), \
            patch("hackfinder.collectors._vertical_util.time.sleep"):
        events = b.collect()
    assert len(events) == 6
    assert len([r for r in calls if r.url.path == "/hosting/public/events"]) == 3
    assert all(ev.url.startswith("https://builderbase.com/event/") for ev in events)
    by = {ev.source_id: ev for ev in events}
    assert by[rows[1]["id"]].format == "hybrid"
    assert any(ev.url.endswith("/2027-epfl-quantum-hackathon") for ev in events)
    assert all(ev.location is None for ev in events if ev.format == "online")


def test_eventbrite_national_listings_and_schema_relevance():
    events, last, total = e.parse((FIX / "eventbrite/gap_b_search.html").read_text(encoding="utf-8"))
    by = {ev.source_id: ev for ev in events}
    assert last == 1 and total >= 14
    assert {"2004980928931", "2005534115527", "1987490057263", "2004880385202",
            "2006366834211", "2005503457829", "2005782300856", "2004279059621",
            "2004444642885", "2004408368387", "2005308915949"} <= by.keys()
    assert by["2004980928931"].url.startswith("https://www.eventbrite.co.nz/")
    assert by["2006366834211"].url.startswith("https://www.eventbrite.nl/")
    assert by["1987490057263"].country == "DE"
    assert by["2004279059621"].format == "online"
    assert by["2005308915949"].description.startswith("AECtech+")


def test_eventbrite_search_urls_and_scope_stability():
    assert e.search_urls("city:germany--hamburg") == ["https://www.eventbrite.de/d/germany--hamburg/hackathon/"]
    assert e.search_urls("city:new-zealand")[0] == "https://www.eventbrite.co.nz/d/new-zealand/hackathon/"
    assert e.search_urls("city:australia")[0].startswith("https://www.eventbrite.com.au/")
    assert any(url.endswith("/womenhack/") for url in e.search_urls("city:france"))
    before = list(e.COUNTRY_TERMS)
    e.search_urls("online")
    assert e.COUNTRY_TERMS == before
    assert "city:austria" in e.scopes("full")
    assert e.scopes("quick")[0] == "online"


def test_eventbrite_domain_aliases_dedupe_by_id():
    event = e.parse((FIX / "eventbrite/gap_b_search.html").read_text(encoding="utf-8"))[0][0]
    alias = event.model_copy(update={"url": event.url.replace("eventbrite.co.nz", "eventbrite.com")})
    with patch.object(e, "_use_browser", False), patch.object(e, "robots"), \
            patch.object(e, "_pages", side_effect=[[event], [alias]]), \
            patch.object(e, "search_urls", return_value=["https://www.eventbrite.com/d/online/hackathon/"] * 2), \
            patch.object(e.time, "sleep"):
        assert len(e.collect_scope("online")) == 1


def test_luma_calendar_cards_get_description_before_filtering():
    cards = data("luma/gap_b_cards.json")
    details = data("luma/gap_b_details.json")
    calls = []

    def get(client, params):
        calls.append(params)
        return details[params["event_api_id"]]

    with patch.object(l, "_get", side_effect=get), \
            patch.object(l, "_entries", {}), patch.object(l, "_calendars", {}), patch.object(l, "_hosts", {}):
        events = l.relevant_events(l._calendar_rows(None, cards))
    assert len(events) == 5
    assert len(calls) == 4  # Startup title is sufficient; ordinary dinner is never fetched.
    assert all(call["_path"] == "/event/get" for call in calls)
    assert any(ev.title == "3 Day Startup 2027" for ev in events.values())
    assert any(ev.title.startswith("Build a GTM Automation") for ev in events.values())
    assert all(ev.description for ev in events.values() if "Startup" not in ev.title)
    assert all(ev.url.startswith("https://luma.com/") for ev in events.values())


def test_luma_candidate_is_not_automatic_relevance():
    card = copy.deepcopy(data("luma/gap_b_cards.json")[0])
    raw = card["event"]
    detail = {"event": {**raw, "description": "A friendly conversation about new products."}}
    with patch.object(l, "_get", return_value=detail):
        assert not l.relevant_events(l._calendar_rows(None, [card]))
    # Missing/deleted public details are skipped; access refusals propagate to the existing cooldown.
    response = httpx.Response(404, request=httpx.Request("GET", "https://api.lu.ma/event/get"))
    with patch.object(l, "_get", side_effect=httpx.HTTPStatusError("gone", request=response.request, response=response)):
        assert not list(l._calendar_rows(None, [card]))
    with patch.object(l, "_get", side_effect=RuntimeError("blocked: HTTP 403")), pytest.raises(RuntimeError, match="blocked"):
        list(l._calendar_rows(None, [card]))


def test_luma_verified_gap_calendars():
    seeds = l.seed_calendars()
    coverage = data("luma/gap_b_coverage.json")
    assert len(coverage) == 19
    assert all(row["calendar_api_id"] in seeds and row["platform_url"].startswith("https://luma.com/")
               and row["findings"] for row in coverage)
    assert {"cal-ABP5ZIp4UFo0FTe", "cal-jwGom6BukecGhoN", "cal-igh9rxZ6WoNguRK",
            "cal-nHZp8WQOY6nFUKW", "cal-ObXRLmBUISp8LQh", "cal-wD4MVXRRpobjFRS",
            "cal-FWSGvYUdYxl6gUE", "cal-dxFHmxFvvHLtbTO", "cal-5x1GA3vKpLS1cRG",
            "cal-EzT6ZbpXd3YSSNn", "cal-D2Carg60EARoJlC", "cal-285u93bhflqKin1",
            "cal-9wVY2dTsZH64pG4", "cal-5FLOkSaphhpP5EL", "cal-EVJ0XV6EJegxAT7"} <= seeds.keys()
