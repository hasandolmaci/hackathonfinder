"""AKINDO: the public JSON the app.akindo.io listing pages load (api.akindo.io/public/...).

Two programme types: WaveHacks (recurring build waves with grants; one event per programme, dated by
its open wave) and one-off hackathons. Test/probe listings are skipped.
"""
import re
import time
from datetime import datetime, timezone
from hackfinder.models import Event
from ._platforms_util import plain
from ._signals_util import money, signals
from ._vertical_util import MAX_PAGES, client, dt, polite_json, warn_limit

SOURCE = {"id": "akindo", "name": "AKINDO", "url": "https://app.akindo.io/wave-hacks",
          "method": "api", "default_kind": "hackathon"}
API = "https://api.akindo.io/public"
JUNK = re.compile(r"^(probe|test)\b|example\.com", re.I)


def _amount(value):
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _tags(row, key):
    return [t["tag"]["name"] for t in row.get(key) or [] if (t.get("tag") or {}).get("name")]


def wave_hack(row, now=None):
    now = now or datetime.now(timezone.utc)
    wave = row.get("activeWave") or {}
    deadline = dt(wave.get("submissionDeadline"))
    if not row.get("isPublic", True) or not deadline or deadline < now or JUNK.search(row.get("title") or ""):
        return None
    amount, token = _amount(wave.get("grantAmount") or row.get("grantFixedAmount")), (row.get("grantDenomination") or {}).get("name")
    text = " ".join(x for x in (row.get("tagline"), plain(row.get("description"))) if x)
    return Event(source="akindo", source_id=row["id"], url=f"https://app.akindo.io/wave-hacks/{row['id']}",
                 title=row["title"], description=text or None, start=dt(wave.get("startedAt") or wave.get("openedAt")),
                 end=deadline, registration_deadline=deadline, format="online",
                 organizer=(row.get("community") or {}).get("name"),
                 image=((row.get("community") or {}).get("iconAsset") or {}).get("url"),
                 prize=f"{amount:,.0f} {token}" if amount and token else None,
                 tags=["web3"] + _tags(row, "waveHackTags")[:5],
                 signals=signals(text=text, registrations=row.get("builderCount"), **money(amount, token)),
                 kind="hackathon", confidence=0.9, classified_by="source")


def hackathon(row, now=None):
    now = now or datetime.now(timezone.utc)
    end = dt(row.get("expiredAt"))
    if (not row.get("isPublic", True) or not end or end < now
            or JUNK.search(row.get("title") or "") or JUNK.search(row.get("communityUrl") or "")):
        return None
    amount, token = _amount(row.get("rewardAmount")), (row.get("rewardDenomination") or {}).get("name")
    return Event(source="akindo", source_id=row["id"], url=f"https://app.akindo.io/hackathons/{row['id']}",
                 title=row["title"], description=plain(row.get("description")), start=dt(row.get("openedAt")),
                 end=end, registration_deadline=end, format="online",
                 organizer=(row.get("community") or {}).get("name"),
                 prize=f"{amount:,.0f} {token}" if amount and token else None,
                 tags=["web3"] + _tags(row, "hackathonTags")[:5],
                 signals=signals(text=plain(row.get("description")), **money(amount, token)),
                 kind="hackathon", confidence=0.9, classified_by="source")


def collect():
    events = []
    with client(timeout=20) as c:
        for path, build in (("wave-hacks", wave_hack), ("hackathons", hackathon)):
            for page in range(1, MAX_PAGES + 1):
                data = polite_json(c, f"{API}/{path}", params={"page": page})
                events += [e for e in map(build, data.get("items") or []) if e]
                if page >= (data.get("meta") or {}).get("totalPages", 0) or not data.get("items"):
                    break
            else:
                warn_limit(__name__, path)
    return events
