"""Offline checks for the sources added after the HackathonRadar comparison (2026-12-08)."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from hackfinder.collectors import akindo, angelhack, cerebralvalley, manual

FIX = ROOT / "tests" / "fixtures"


def read(cid, name):
    return (FIX / cid / name).read_text(encoding="utf-8")


def fields(events):
    assert len({e.url for e in events}) == len(events)
    for e in events:
        assert e.url.startswith("https://") and e.title and e.source
        for stamp in (e.start, e.end, e.registration_deadline):
            assert stamp is None or stamp.utcoffset() == timedelta(0)


def test_cerebralvalley_itemlist():
    html = read("cerebralvalley", "events.html")
    assert len(cerebralvalley.items(html)) >= 20
    future = html.replace("2026-12-", "2098-12-")  # keep the fixture's events upcoming forever
    events = cerebralvalley.parse(future)
    fields(events)
    chatgpt = next(e for e in events if e.title == "Built for ChatGPT Hackathon")
    assert chatgpt.kind == "hackathon" and chatgpt.location == "San Francisco, US" and chatgpt.format == "in-person"
    assert chatgpt.url == "https://cerebralvalley.ai/e/openai-built-for-chatgpt-sf-hackathon"
    assert all("utm_" not in e.url for e in events)
    assert all(e.kind == "hackathon" and cerebralvalley.HACK.search(e.title) for e in events)
    assert not any("Harvard" in e.title or "Meetup" in e.title for e in events)
    assert cerebralvalley.parse(html.replace("2026-12-", "2000-12-")) == []


def test_akindo_waves_and_hackathons():
    waves = json.loads(read("akindo", "wave-hacks.json"))["items"]
    before = datetime(2026, 11, 20, tzinfo=timezone.utc)  # Midnight wave 3 accepts submissions until Nov 30
    open_waves = [e for e in (akindo.wave_hack(r, before) for r in waves) if e]
    fields(open_waves)
    midnight = next(e for e in open_waves if "Midnight" in e.title)
    assert midnight.end == datetime(2026, 11, 30, 15, tzinfo=timezone.utc) and midnight.prize == "5,000 USDT"
    assert midnight.url == "https://app.akindo.io/wave-hacks/jaMZjqPOBsLXvjdG" and "web3" in midnight.tags
    assert not [r for r in waves if akindo.wave_hack(r, datetime(2026, 12, 8, tzinfo=timezone.utc))
                and "Midnight" in r["title"]]
    hacks = json.loads(read("akindo", "hackathons.json"))["items"]
    kept = [e for e in (akindo.hackathon(r, before) for r in hacks) if e]
    assert all(not e.title.startswith("probe") for e in kept)


def test_angelhack_status_filter():
    rows = json.loads(read("angelhack", "events.json"))
    assert angelhack.parse(rows) == []  # all marked past by AngelHack
    rows[0]["event-status"] = [337]
    events = angelhack.parse(rows)
    fields(events)
    assert len(events) == 1 and events[0].kind == "hackathon" and events[0].organizer == "AngelHack"
    rows[0]["event-type"] = [346]  # developer-event, not a hackathon
    assert angelhack.parse(rows) == []


def test_manual_submissions():
    rows = [{"url": "https://example.org/hack", "title": "City Hack", "kind": "hackathon", "start": "2098-03-14",
             "end": "2098-03-16", "format": "in-person", "location": "Eindhoven, Netherlands", "prize": "$5,000"},
            {"url": "https://example.org/old", "title": "Old Hack", "kind": "hackathon", "start": "2001-01-01"},
            {"url": "http://example.org/insecure", "title": "Bad", "start": "2098-01-01"},
            {"url": "https://example.org/odd", "title": "Odd", "kind": "party", "start": "2098-01-01"}]
    events = manual.parse(rows)
    fields(events)
    assert [e.title for e in events] == ["City Hack", "Odd"]
    assert events[0].classified_by == "manual" and events[0].signals.get("prize_amount") == 5000
    assert events[1].kind == "unknown"
    assert all(e.url.startswith("https://") and e.source == "manual" for e in manual.collect())


def test_unknown_rows_show_the_listing_site():
    from hackfinder.store import listed_source
    hosts = {"unstop": "unstop", "devpost": "devpost", "zindi": "zindi"}
    assert listed_source("https://unstop.com/hackathons/x-1", hosts) == "unstop"
    assert listed_source("https://secure.devpost.com/x", hosts) == "devpost"
    assert listed_source("https://zindi.africa/competitions/x", hosts) == "zindi"
    assert listed_source("https://lkygbpc.agorize.com/en/challenges/x", hosts) == "agorize.com"
    assert listed_source("https://www.hack.example.co.uk/", hosts) == "example.co.uk"
    assert listed_source("", hosts) == "unknown"
