"""Event storage rules: display hygiene, per-source upserts, lifecycle, and the merged view.

event_sources holds what each source said; events is rebuilt from the active,
not-yet-past source rows with dedupe(). Failed or partial crawls never call
mark_misses(), so they cannot hide anything.
"""
from __future__ import annotations

from urllib.parse import urlsplit

from datetime import datetime, timedelta, timezone
import hashlib
import re

from . import db
from .dedupe import dedupe, event_key, normalize_url
from .models import Event

MISSES_BEFORE_INACTIVE = 2


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: datetime | None) -> str | None:
    """One sortable text form for every stored timestamp."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat(timespec="microseconds")


def day_start(now: datetime) -> str:
    """Events whose end (or start) is before this are past."""
    return iso(now.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0))


_ZERO_PRIZE = re.compile(r"^\D{0,6}0+(?:[.,]0+)?\D{0,6}$")


_JUNK_TITLE = re.compile(r"^\s*(test|testing|demo|sample|untitled|asdf+|qwerty)\s*\d*\s*$", re.I)


def is_junk(event: Event) -> bool:
    return len(event.title.strip()) < 3 or bool(_JUNK_TITLE.match(event.title))


def clean(event: Event) -> Event:
    """Display hygiene shared by all sources."""
    start, end = event.start, event.end
    now = utcnow()
    if start is not None:
        start = start.replace(tzinfo=timezone.utc) if start.tzinfo is None else start
        if start > now + timedelta(days=365 * 2):
            start, end = None, None
    if start is not None and end is not None:
        end = end.replace(tzinfo=timezone.utc) if end.tzinfo is None else end
        if end < start:
            if end < start - timedelta(days=1):
                start, end = end, start
            else:
                end = None
    elif end is not None and event.start is None:
        end = end.replace(tzinfo=timezone.utc) if end.tzinfo is None else end
    prize = (event.prize or "").strip()
    if not prize or _ZERO_PRIZE.match(prize) or event.prize_usd == 0:
        prize = None
    elif len(prize) > 60:
        prize = prize[:57].rsplit(" ", 1)[0].rstrip(";,") + "…"
    updates = {"prize": prize, "start": start, "end": end}
    if event.prize_usd == 0:
        updates["prize_usd"] = None
    return event.model_copy(update=updates)


def ident(event: Event) -> str:
    return f"id:{event.source_id}" if event.source_id else f"url:{normalize_url(event.url)}"


def _hash(event: Event) -> str:
    payload = event.model_dump(mode="json", exclude={"fetched_at", "also_on"})
    return hashlib.sha256(db.dumps(payload).encode("utf-8")).hexdigest()


def _past(event: Event, cutoff: str) -> bool:
    when = event.end or event.start
    return when is not None and iso(when) < cutoff


def _closed(event: Event, now: datetime, cutoff: str) -> bool:
    """Not joinable any more: registration closed, or an in-person/hybrid event already under way.
    Online submission windows that started earlier stay open until their end or deadline."""
    if event.registration_deadline and event.registration_deadline < now:
        return True
    return (event.registration_deadline is None and event.start is not None and iso(event.start) < cutoff
            and event.format in ("in-person", "hybrid"))


def upsert_sources(conn: db.Connection, source: str, scope_key: str,
                   pairs: list[tuple[Event, Event]], seen_at: datetime) -> int:
    """Store (raw, processed) pairs for one source/scope. Seen rows become active again."""
    now = iso(seen_at)
    rows = {}
    for raw, event in pairs:
        rows[ident(event)] = (source, ident(event), scope_key, event_key(event),
                              db.dumps(raw.model_dump(mode="json")), db.dumps(event.model_dump(mode="json")),
                              _hash(event), now, now)
    conn.executemany(
        """INSERT INTO event_sources (source, ident, scope_key, event_key, raw, data, content_hash,
                                      first_seen, last_seen, miss_count, active)
           VALUES (?, ?, ?, ?, CAST(? AS JSONTYPE), CAST(? AS JSONTYPE), ?, ?, ?, 0, TRUE)
           ON CONFLICT (source, ident) DO UPDATE SET
               scope_key = excluded.scope_key, event_key = excluded.event_key, raw = excluded.raw,
               data = excluded.data, content_hash = excluded.content_hash,
               last_seen = excluded.last_seen, miss_count = 0, active = TRUE""",
        rows.values())
    return len(rows)


def active_count(conn: db.Connection, source: str, scope_key: str) -> int:
    row = conn.fetchone("SELECT COUNT(*) AS n FROM event_sources WHERE source = ? AND scope_key = ? AND active = TRUE",
                        (source, scope_key))
    return int(row["n"]) if row else 0


def mark_misses(conn: db.Connection, source: str, scope_key: str, run_started: datetime) -> None:
    """Call only after a successful, exhaustive crawl of this source/scope."""
    started = iso(run_started)
    conn.execute("""UPDATE event_sources SET miss_count = miss_count + 1
                    WHERE source = ? AND scope_key = ? AND active = TRUE AND last_seen < ?""",
                 (source, scope_key, started))
    conn.execute("""UPDATE event_sources SET active = FALSE
                    WHERE source = ? AND scope_key = ? AND active = TRUE AND miss_count >= ?""",
                 (source, scope_key, MISSES_BEFORE_INACTIVE))


def _search_text(event: Event) -> str:
    parts = [event.title, event.description, event.location, event.organizer, " ".join(event.tags)]
    return " ".join(p for p in parts if p).casefold()


def _source_metas() -> dict[str, dict]:
    """Collector SOURCE dicts, for reclassifying stored rows. Empty when collectors cannot be imported."""
    try:
        from .worker import load
        return {cid: {**module.SOURCE, "id": cid} for cid, module in load().items()}
    except Exception:
        return {}


def _base(host: str) -> str:
    """Site label used to match hosts: "secure.devpost.com" -> "devpost", "zindi.africa" -> "zindi"."""
    parts = host.lower().removeprefix("www.").split(".")
    return parts[-3] if len(parts) > 2 and parts[-2] in ("co", "com", "org", "ac") else parts[-2] if len(parts) > 1 else host


def listed_source(url: str, hosts: dict[str, str]) -> str:
    """The site an event is listed on, for rows whose origin is not a collector ("unknown"):
    a collector id when its site hosts the URL, otherwise the bare domain."""
    host = urlsplit(url).netloc.lower().split(":")[0].removeprefix("www.")
    if not host:
        return "unknown"
    parts = host.split(".")
    keep = 3 if len(parts) > 2 and parts[-2] in ("co", "com", "org", "ac") else 2
    return hosts.get(_base(host)) or ".".join(parts[-keep:])


def _collector_hosts() -> dict[str, str]:
    from .collectors import COLLECTOR_IDS
    hosts = {}
    for cid, meta in _source_metas().items():
        base = _base(urlsplit(meta.get("url") or "").netloc)
        if base and (base not in hosts or base == cid):
            hosts[base] = cid
    return {**{cid: cid for cid in COLLECTOR_IDS if cid.isalpha()}, **hosts}


def reclassify(row: dict, metas: dict[str, dict]) -> Event:
    """Re-run classify() on a source row's raw event so new rules apply without re-crawling."""
    from .classify import classify
    event = Event.model_validate(db.loads(row["data"]))
    if not row["raw"]:
        return event
    raw = Event.model_validate(db.loads(row["raw"]))
    result = classify(raw, metas.get(row["source"], {"id": row["source"]}))
    return event.model_copy(update=dict(kind=result.kind, confidence=result.confidence,
                                        classified_by=result.classified_by))


def remerge(conn: db.Connection, now: datetime | None = None, reclassify_rows: bool = True) -> int:
    """Rebuild the merged events table from active source rows. Returns active event count."""
    now = now or utcnow()
    stamp, cutoff = iso(now), day_start(now)
    rows = conn.fetchall("SELECT source, ident, event_key, data, raw, first_seen, last_seen FROM event_sources WHERE active = TRUE")
    seen = {(r["source"], r["ident"]): (r["first_seen"], r["last_seen"]) for r in rows}
    first_by_key: dict[str, str] = {}
    for row in rows:
        first = first_by_key.get(row["event_key"])
        first_by_key[row["event_key"]] = min(first, row["first_seen"]) if first else row["first_seen"]
    metas = _source_metas() if reclassify_rows else {}
    events_by_row = [reclassify(r, metas) if reclassify_rows else Event.model_validate(db.loads(r["data"])) for r in rows]
    current = [e for e in events_by_row if not _past(e, cutoff) and not _closed(e, now, cutoff)]
    # Past source rows will never be shown again: delete them (a source that still lists one re-adds and loses it).
    past = [(r["source"], r["ident"]) for r, e in zip(rows, events_by_row) if _past(e, cutoff)]
    conn.executemany("DELETE FROM event_sources WHERE source = ? AND ident = ?", past)
    conn.execute("DELETE FROM event_sources WHERE active = FALSE AND last_seen < ?", (iso(now - timedelta(days=14)),))
    existing = {r["key"]: r["first_seen"] for r in conn.fetchall("SELECT key, first_seen FROM events")}
    from .score import Context, prize_usd
    history = [Event.model_validate(db.loads(r["data"])) for r in conn.fetchall("SELECT data FROM events")]
    rate_row = conn.fetchone("SELECT data FROM score_cache WHERE key = 'ecb'")
    rates = db.loads(rate_row["data"])["rates"] if rate_row else None
    recent = iso(now - timedelta(days=180))
    cohort = [e for r, e in zip(rows, events_by_row) if r["last_seen"] >= recent]
    context = Context([e for e in cohort if not _past(e, cutoff)], history, rates)
    merged, hosts = {}, None
    for event in dedupe(current):
        event = event.model_copy(update={"prize_usd": prize_usd(event, rates)})
        key = event_key(event)
        first, last = seen.get((event.source, ident(event)), (stamp, stamp))
        first = min(x for x in (existing.get(key), first_by_key.get(key), first) if x)
        if event.source == "unknown" or "unknown" in event.also_on:
            hosts = hosts if hosts is not None else _collector_hosts()
            source = listed_source(event.url, hosts) if event.source == "unknown" else event.source
            event = event.model_copy(update={"source": source,
                                             "also_on": [s for s in event.also_on if s not in ("unknown", source)]})
        merged[key] = (key, db.dumps(event.model_dump(mode="json")), event.source, event.kind, event.format,
                       event.title, _search_text(event), iso(event.start), iso(event.end),
                       iso(event.registration_deadline), event.prize_usd, event.participants,
                       first, last, stamp)
    conn.executemany(
        """INSERT INTO events (key, data, source, kind, format, title, search, start_at, end_at, deadline_at,
                               prize_usd, participants, first_seen, last_seen, status, updated_at)
           VALUES (?, CAST(? AS JSONTYPE), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
           ON CONFLICT (key) DO UPDATE SET
               data = excluded.data, source = excluded.source, kind = excluded.kind, format = excluded.format,
               title = excluded.title, search = excluded.search, start_at = excluded.start_at,
               end_at = excluded.end_at, deadline_at = excluded.deadline_at, prize_usd = excluded.prize_usd,
               participants = excluded.participants, first_seen = excluded.first_seen,
               last_seen = excluded.last_seen, status = 'active', updated_at = excluded.updated_at""",
        merged.values())
    # Everything not rebuilt in this merge is gone: expired, closed, vanished from its sources, or a duplicate
    # whose key changed. Delete rather than hide, so the table only holds what the site shows.
    conn.execute("DELETE FROM events WHERE updated_at <> ?", (stamp,))
    rescore(conn, context)
    return len(merged)


def register_source(conn: db.Connection, meta: dict) -> None:
    conn.execute("""INSERT INTO sources (id, name, method) VALUES (?, ?, ?)
                    ON CONFLICT (id) DO UPDATE SET name = excluded.name, method = excluded.method""",
                 (meta["id"], meta.get("name", meta["id"]), meta.get("method", "api")))


def record_source(conn: db.Connection, source: str, *, ran_at: datetime, ok: bool, error: str | None,
                  count: int, duration_ms: int, backoff_until: datetime | None = None) -> None:
    conn.execute("""UPDATE sources SET last_run_at = ?, last_success_at = CASE WHEN ? THEN ? ELSE last_success_at END,
                        last_error = ?, last_count = ?, last_duration_ms = ?, backoff_until = ?
                    WHERE id = ?""",
                 (iso(ran_at), ok, iso(ran_at), error, count, duration_ms, iso(backoff_until), source))


def record_scope(conn: db.Connection, source: str, scope_key: str, *, crawled_at: datetime,
                 count: int, saturated: bool, error: str | None) -> None:
    conn.execute("""INSERT INTO scopes (source, scope_key, last_crawled_at, last_count, saturated, last_error)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT (source, scope_key) DO UPDATE SET
                        last_crawled_at = excluded.last_crawled_at, last_count = excluded.last_count,
                        saturated = excluded.saturated, last_error = excluded.last_error""",
                 (source, scope_key, iso(crawled_at), count, saturated, error))


def record_run(conn: db.Connection, *, pass_name: str, source: str, scope_key: str, started_at: datetime,
               finished_at: datetime, status: str, rows: int, exhaustive: bool, error: str | None) -> None:
    conn.execute("""INSERT INTO crawl_runs (pass_name, source, scope_key, started_at, finished_at,
                                            status, rows, exhaustive, error)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                 (pass_name, source, scope_key, iso(started_at), iso(finished_at), status, rows, exhaustive, error))


def rescore(conn: db.Connection, context=None) -> int:
    """Refresh every stored score, coordinate, category, flag, country and region, including historical editions."""
    from .categories import categorize, flags, pack, sponsors
    from .geo import locate
    from .geocoder import Geocoder
    from .regions import country_name, resolve
    from .score import Context, VERSION, score_event

    rows = conn.fetchall("SELECT key, data, status FROM events")
    events = [Event.model_validate(db.loads(row["data"])) for row in rows]
    if context is None:
        active = [Event.model_validate(db.loads(row["data"])) for row in
                  conn.fetchall("SELECT data FROM event_sources WHERE active = TRUE AND last_seen >= ?",
                                (iso(utcnow() - timedelta(days=180)),))]
        rate_row = conn.fetchone("SELECT data FROM score_cache WHERE key = 'ecb'")
        context = Context(active, events, db.loads(rate_row["data"])["rates"] if rate_row else None)
    updates = []
    online = Geocoder(conn)  # cached Nominatim lookups: active events only, capped per run (HF_GEOCODE_MAX)
    for row, event in zip(rows, events):
        result = score_event(event, context)
        lat, lon, geo_code = locate(event, online if row["status"] == "active" else None)
        cats, event_flags, brands = categorize(event), flags(event), sponsors(event)
        code, region = resolve(event, geo_code=geo_code)
        data = {**db.loads(row["data"]), "categories": cats, "flags": event_flags,
                "country_code": code, "region": region, "country_name": country_name(code), "sponsors": brands}
        updates.append((result["score"], result["score_confidence"], db.dumps(result["score_detail"]),
                        VERSION, lat, lon, pack(cats), pack(event_flags), code, region, pack(brands), db.dumps(data), row["key"]))
    conn.executemany("""UPDATE events SET score = ?, score_conf = ?, score_detail = CAST(? AS JSONTYPE),
                        score_version = ?, lat = ?, lon = ?, cats = ?, flags = ?, country_code = ?, region = ?, sponsors = ?,
                        data = CAST(? AS JSONTYPE)
                        WHERE key = ?""", updates)
    return len(updates)
