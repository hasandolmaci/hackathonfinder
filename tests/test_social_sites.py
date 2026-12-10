"""Site adapters for the social collectors, on synthetic pages shaped like the real logged-out markup
(checked 2026-12-10). Only post URLs and outbound links are taken from posts."""
from datetime import datetime, timedelta, timezone

from hackfinder.collectors import bluesky, facebook, hackernews, mastodon, reddit, telegram, threads, xcom

NOW = datetime(2026, 12, 10, 12, tzinfo=timezone.utc)
RECENT = (NOW - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%S")


def test_reddit_link_and_text_posts():
    html = f"""
    <shreddit-post permalink="/r/hackathon/comments/a1/link/" content-href="https://devpost.example/hack"
      created-timestamp="{RECENT}.000000+0000"></shreddit-post>
    <shreddit-post permalink="/r/hackathon/comments/a2/text/" content-href="https://www.reddit.com/r/hackathon/comments/a2/text/"
      created-timestamp="{RECENT}.000000+0000"><div slot="text-body"><a href="https://lu.ma/abc">sign up</a></div></shreddit-post>
    <shreddit-post permalink="/r/hackathon/comments/a3/nolink/" content-href="https://www.reddit.com/r/x/"
      created-timestamp="{RECENT}.000000+0000"><p>looking for a team</p></shreddit-post>
    <shreddit-post permalink="/r/hackathon/comments/a4/old/" content-href="https://old.example/"
      created-timestamp="2026-01-01T00:00:00.000000+0000"></shreddit-post>"""
    posts = reddit.parse(html, NOW)
    assert [p.url for p in posts] == ["https://www.reddit.com/r/hackathon/comments/a1/link/",
                                      "https://www.reddit.com/r/hackathon/comments/a2/text/"]
    assert posts[0].links == ("https://devpost.example/hack",) and posts[1].links == ("https://lu.ma/abc",)


def test_x_post_time_from_status_id():
    assert xcom.posted("2130755644487537033").date().isoformat() == "2026-12-09"
    html = """<article><a href="/MLHacks/status/2130755644487537033">x</a>
      <a href="https://t.co/abc">link</a><a href="/MLHacks/status/2130755644487537033/photo/1">p</a></article>
      <article><a href="/MLHacks/status/2130755644487537034">no link</a></article>"""
    posts = xcom.parse(html, NOW)
    assert [(p.url, p.links) for p in posts] == [("https://x.com/MLHacks/status/2130755644487537033", ("https://t.co/abc",))]


def test_threads_unwraps_outbound_links():
    html = f"""<div><div><a href="/@org/post/AAA"><time datetime="{RECENT}.000Z">2d</time></a></div>
      <span>Join us <a href="https://l.threads.com/?u=https%3A%2F%2Fluma.com%2Fevt%3Futm_id%3D1&e=x">luma.com/evt</a></span></div>
      <div><div><a href="/@b/post/BBB"><time datetime="{RECENT}.000Z">2d</time></a></div><span>no link</span></div>"""
    posts = threads.parse(html, NOW)
    assert [(p.url, p.links) for p in posts] == [("https://www.threads.com/@org/post/AAA", ("https://luma.com/evt",))]


def test_telegram_messages_and_paging():
    html = f"""<div class="tgme_widget_message" data-post="hackathons/963">
      <div class="tgme_widget_message_text">Hack <a href="https://hack.example/2027">register</a></div>
      <time datetime="{RECENT}+00:00"></time></div>
      <a class="tme_messages_more" href="/s/hackathons?before=927"></a>"""
    posts, more = telegram.parse(html, NOW)
    assert [(p.url, p.links) for p in posts] == [("https://t.me/hackathons/963", ("https://hack.example/2027",))]
    assert more == "https://t.me/s/hackathons?before=927"


def test_bluesky_facets_and_embeds():
    data = {"cursor": "25", "posts": [{
        "uri": "at://did:plc:abc/app.bsky.feed.post/3k", "author": {"did": "did:plc:abc"},
        "record": {"text": "hackathon!", "createdAt": RECENT + "Z",
                   "facets": [{"features": [{"$type": "app.bsky.richtext.facet#link", "uri": "https://hack.example/a"}]}]},
        "embed": {"external": {"uri": "https://hack.example/b"}}}]}
    posts, cursor = bluesky.parse(data, NOW)
    assert cursor == "25" and posts[0].url == "https://bsky.app/profile/did:plc:abc/post/3k"
    assert posts[0].links == ("https://hack.example/a", "https://hack.example/b")


def test_mastodon_drops_hashtag_and_mention_links():
    rows = [{"id": "9", "url": "https://fosstodon.org/@a/9", "created_at": RECENT + ".000Z", "card": None,
             "content": '<p><a href="https://other.social/tags/hackathon" class="mention hashtag" rel="tag">#<span>hackathon</span></a> '
                        '<span class="h-card"><a href="https://other.social/@b" class="u-url mention">@b</a></span> '
                        '<a href="https://hack.example/x" rel="nofollow">hack.example/x</a></p>'}]
    posts, max_id = mastodon.parse(rows, NOW)
    assert max_id == "9" and posts[0].links == ("https://hack.example/x",)


def test_hackernews_story_links():
    data = {"page": 0, "nbPages": 2, "hits": [
        {"objectID": "1", "created_at": RECENT + ".000Z", "url": "https://hack.example/2027"},
        {"objectID": "2", "created_at": RECENT + ".000Z", "url": None, "story_text": "no link here"}]}
    posts, more = hackernews.parse(data, NOW)
    assert more and [(p.url, p.links) for p in posts] == [("https://news.ycombinator.com/item?id=1", ("https://hack.example/2027",))]


def test_facebook_event_page():
    html = ('<meta property="og:title" content="Beacon Hacks &amp; Friends">'
            '"current_start_timestamp":1798988400,"is_canceled":false,"is_online":true,'
            '"event_buy_ticket_url":"https:\\/\\/hack.example\\/?fbclid=1"')
    search = '<a href="https://www.facebook.com/events/1527965279363912/?__tn__=%3C">x</a>"\\/events\\/1148928037640651\\/"'
    assert facebook.event_ids(search) == ["1527965279363912", "1148928037640651"]
    event = facebook.parse_event(html, "1527965279363912", NOW)
    assert event.title == "Beacon Hacks & Friends" and event.kind == "hackathon" and event.format == "online"
    assert event.start == datetime(2027, 1, 3, 15, tzinfo=timezone.utc)
    assert event.signals == {"social_url": "https://www.facebook.com/events/1527965279363912/",
                             "ticket_url": "https://hack.example/"}
    assert facebook.parse_event(html.replace("1798988400", "1700000000"), "1", NOW) is None
    assert facebook.parse_event(html.replace('"is_canceled":false', '"is_canceled":true'), "1", NOW) is None
    assert facebook.parse_event(html.replace("Beacon Hacks", "Hackers Holiday Gala"), "1", NOW) is None
