"""MLH season table and per-event markdown, on pages saved 2026-12-11."""
from datetime import datetime, timezone
from pathlib import Path

from hackfinder.collectors import mlh

PAGES = Path(__file__).parent / "fixtures" / "listings"


def test_table_rows_read_name_slug_dates_and_format():
    rows = mlh.table_rows((PAGES / "mlh_season_2027.md").read_text(encoding="utf-8"))
    by_slug = {r["slug"]: r for r in rows}
    assert len(rows) >= 10
    ugahacks = by_slug["ugahacks-ec"]
    assert ugahacks["name"] == "UGAHacks" and ugahacks["fmt"] == "In Person"
    assert "Athens" in ugahacks["location"]


def test_table_dates_handle_ranges_and_year_crossing():
    start, end = mlh.table_dates("Feb 5 \u2013 7, 2027")
    assert start == datetime(2027, 2, 5, tzinfo=timezone.utc) and end.day == 7
    start, end = mlh.table_dates("Nov 29 \u2013 Dec 2, 2026")
    assert start.month == 11 and end.month == 12 and end.year == 2026
    start, end = mlh.table_dates("Dec 30 \u2013 Jan 2, 2027")
    assert start.year == 2026 and end.year == 2027
    start, end = mlh.table_dates("Feb 20, 2027")
    assert start == end == datetime(2027, 2, 20, tzinfo=timezone.utc)
    assert mlh.table_dates("TBA") == (None, None)


def test_website_skips_mlh_and_prize_links():
    text = (PAGES / "mlh_event_ugahacks.md").read_text(encoding="utf-8")
    assert mlh.website(text, "https://www.mlh.com/") == "https://12.ugahacks.com/"
    assert mlh.website("[Prizes](https://www.mlh.com/events/x/prizes)", "") is None
