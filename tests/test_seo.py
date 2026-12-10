"""Offline tests for the search-engine helpers (hackfinder/seo.py)."""
from hackfinder import seo


def test_rows_escape_and_fill_gaps():
    html = seo.rows([{"url": "https://e.org/?a=1&b=2", "title": "<b>Jam</b>", "kind": "game_jam", "format": "online",
                      "start": "2027-02-11T09:00:00Z", "score": None, "source": "itchio"}])
    assert "&lt;b&gt;Jam&lt;/b&gt;" in html and "a=1&amp;b=2" in html
    assert "Feb 11, 2027" in html and "Online" in html and "--" in html
    assert '<td class="c-pz">—</td>' in html and '<td class="c-src">itch.io</td>' in html and "q-tags" not in html
    # same nine columns and id as the interactive queue in queue.js
    assert html.count("<td") == 9 and seo.short_id({"url": "https://e.org/?a=1&b=2"}) in html


def test_rows_show_every_property():
    html = seo.rows([{"url": "https://x.io/h", "title": "Health Hack", "format": "in-person", "location": "Berlin, Germany",
                      "start": "2027-03-05T09:00:00Z", "end": "2027-03-07T18:00:00Z", "score": 72,
                      "score_confidence": "high", "categories": ["ai", "health"], "prize": "$5,000",
                      "source": "germanhackathons"}], source_names={"luma": "Luma"})
    classes = ["c-st", "c-id", "c-ev", "c-dt", "c-pl", "c-fm", "c-pz", "c-src", "c-sc"]
    assert [html.index(f'<td class="{c}') for c in classes] == sorted(html.index(f'<td class="{c}') for c in classes)
    assert '<span class="q-tag">AI &amp; ML</span><span class="q-tag">Health &amp; Biotech</span>' in html
    assert '<td class="c-dt">Mar 5 - Mar 7, 2027</td>' in html and '<td class="c-fm">In-person</td>' in html
    assert '<td class="c-pz">$5,000</td>' in html and '<td class="c-src">germanhackathons</td>' in html
    assert '<td class="c-sc hi">72</td>' in html
    assert seo.rows([{"url": "u", "title": "t", "source": "luma"}], {"luma": "Luma Events"}).count("Luma Events") == 1


def test_date_range_matches_queue_js():
    assert seo.date_range("2027-03-05T09:00:00Z", "2027-03-07T18:00:00Z") == "Mar 5 - Mar 7, 2027"
    assert seo.date_range("2027-03-05T09:00:00Z", "2027-03-05T18:00:00Z") == "Mar 5, 2027"
    assert seo.date_range("2026-12-30T09:00:00Z", "2027-01-02T18:00:00Z") == "Dec 30, 2026 - Jan 2, 2027"
    assert seo.date_range("2027-03-05", None) == "Mar 5, 2027" and seo.date_range(None, None) == "TBA"


def test_short_id_matches_list_js():
    # JS: h=(h*31+c.charCodeAt(0))>>>0 over the URL; 'HF-'+String(h%10000).padStart(4,'0')
    h = 0
    for c in "https://x.io/":
        h = (h * 31 + ord(c)) % 2**32
    assert seo.short_id({"url": "https://x.io/"}) == f"HF-{h % 10000:04d}"


def test_pagination_links():
    assert seo.pages_nav("/hackathons", 1, 10) == ""
    first = seo.pages_nav("/hackathons", 1, 60)
    assert 'href="/hackathons?page=2" rel="next"' in first and "prev" not in first
    second = seo.pages_nav("/hackathons/ai", 2, 60)
    assert 'href="/hackathons/ai" rel="prev"' in second and "Page 2 of 3" in second


def test_presets_match_list_js_parameters():
    assert seo.preset(seo.LANDINGS["netherlands"][2]) == {"country": "NL"}
    assert seo.preset(seo.LANDINGS["game-jams"][2]) == {"kinds": "game_jam"}
    assert seo.preset(seo.LANDINGS["online"][2]) == {"format": "online"}


def test_site_url_and_robots(monkeypatch):
    monkeypatch.delenv("HF_SITE_URL", raising=False)
    assert seo.site_url("http://hackfinder.vercel.app/") == "https://hackfinder.vercel.app"
    assert seo.site_url("http://localhost:8000/") == "http://localhost:8000"
    monkeypatch.setenv("HF_SITE_URL", "https://hackfinder.eu/")
    assert seo.site_url("http://x.vercel.app/") == "https://hackfinder.eu"
    assert "Sitemap: https://hackfinder.eu/sitemap.xml" in seo.robots("https://hackfinder.eu")


def test_browse_links_skip_thin_pages():
    links = seo.browse_links({"ai": 40, "netherlands": 2}, current="ai")
    assert "/hackathons/ai" in links and 'aria-current=page' in links and "netherlands" not in links
