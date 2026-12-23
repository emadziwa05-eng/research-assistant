"""Collects disarmament and AI-security updates and writes the weekly brief.

Runs on GitHub Actions (see .github/workflows/monitor.yml). Reads
data/sources.json and data/topics.json. Writes:
  data/monitor.json         rolling list of items
  data/briefs/YYYY-Www.json one brief per ISO week, plus briefs/index.json
  data/source-status.json   which sources worked on the last run
"""

import calendar
import concurrent.futures as futures
import datetime as dt
import hashlib
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import feedparser

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
AGENT = "Mozilla/5.0 (compatible; PeaceSecurityMonitor/1.0)"
KEEP_DAYS = 100
MAX_BYTES = 6_000_000
MAX_PER_SOURCE = 60
SUMMARY_CHARS = 300
ARTICLES_PER_RUN = 15
KEEP_PER_NEWS_SOURCE = 60  # busy outlets must not crowd out the rest or slow the site down
MONTHS = {m: n for n, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}
GROUPS = ["un", "institute", "law", "papers", "news"]
NOW = dt.datetime.now(dt.timezone.utc)


def load(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def fetch(url, accept="*/*"):
    headers = {"User-Agent": AGENT, "Accept": accept, "Accept-Language": "en"}
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read(MAX_BYTES), response.geturl()


def reason(error):
    if isinstance(error, urllib.error.HTTPError):
        return f"HTTP {error.code}"
    return (str(getattr(error, "reason", "")) or type(error).__name__)[:120]


def plain(text, limit=None):
    text = re.sub(r"<(script|style)\b.*?</\1>", " ", text or "", flags=re.S | re.I)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s*The post .{0,300} appeared first on .{0,120}$", "", text)
    if limit and len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0].rstrip(",;:. ") + "…"
    return text


def tidy(summary, title):
    """Drops a repeated title and the byline some sites put at the start of a summary."""
    if summary.startswith(title):
        summary = summary[len(title):].lstrip(" .:-–|")
    summary = re.sub(r"^.{0,60}?\S*\.drupal\S*\s+(\d{1,2} \w+ \d{4}\s+)?", "", summary)
    return plain(summary, SUMMARY_CHARS)


def safe_link(url):
    url = (url or "").strip()
    return url if re.match(r"https?://[^\s<>\"']+$", url) else ""


def item_key(link):
    parts = urllib.parse.urlsplit(link)
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query) if not k.lower().startswith(("utm_", "fbclid", "ref"))]
    host = parts.netloc.lower().removeprefix("www.")
    base = host + re.sub(r"v\d+$", "", parts.path.rstrip("/")) + "?" + urllib.parse.urlencode(sorted(query))
    return hashlib.sha256(base.encode()).hexdigest()[:16]


def compile_topics(topics):
    compiled = []
    for topic in topics:
        exact = [k for k in topic["keywords"] if k.isupper()]
        loose = [k for k in topic["keywords"] if not k.isupper()]
        patterns = []
        if exact:
            patterns.append(re.compile(r"(?<!\w)(" + "|".join(map(re.escape, exact)) + r")(?!\w)"))
        if loose:
            patterns.append(re.compile(r"(?<!\w)(" + "|".join(map(re.escape, loose)) + r")(?!\w)", re.I))
        compiled.append((topic["id"], patterns, topic.get("groups")))
    return compiled


def tag(text, topics, group=None):
    """A topic with `groups` applies only to sources in those groups."""
    return [tid for tid, patterns, groups in topics if (not groups or group in groups) and any(p.search(text) for p in patterns)]


def discover(home):
    """Finds feeds a site advertises in its own page header."""
    body, final = fetch(home, "text/html")
    page = body.decode("utf-8", "replace")
    found = []
    for link in re.findall(r"<link\b[^>]*>", page, flags=re.I):
        if re.search(r"application/(rss|atom)\+xml", link, re.I):
            href = re.search(r"href=[\"']([^\"']+)", link, re.I)
            if href and "comments" not in href.group(1):
                found.append(urllib.parse.urljoin(final, html.unescape(href.group(1))))
    return found[:3]


def read_feed(url):
    body, _ = fetch(url, "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5")
    return [e for e in feedparser.parse(body).entries if e.get("title")]


def find_date(text):
    """Reads '21 Dec 2026' or '2026-12-21'."""
    if found := re.search(r"(20\d\d)-(\d\d)-(\d\d)", text or ""):
        return tuple(map(int, found.groups())) + (12, 0, 0, 0, 0, 0)
    if (found := re.search(r"(\d{1,2}) ([A-Za-z]{3})[a-z]* (20\d\d)", text or "")) and found[2].lower() in MONTHS:
        return (int(found[3]), MONTHS[found[2].lower()], int(found[1]), 12, 0, 0, 0, 0, 0)
    return None


def read_page(page, known):
    """Reads a news page that has no feed. `item` is a pattern with the groups link, title and, if shown, date and summary."""
    body, final = fetch(page["url"], "text/html")
    entries = []
    for found in list(re.finditer(page["item"], body.decode("utf-8", "replace"), re.S))[:ARTICLES_PER_RUN]:
        part = found.groupdict()
        link = urllib.parse.urljoin(final, html.unescape(part["link"]))
        entry = {"title": html.unescape(part["title"]), "link": link, "summary": part.get("summary") or "", "published_parsed": find_date(part.get("date"))}
        if not entry["published_parsed"]:  # the list shows no date, so take it from the article
            old = known.get(item_key(link))
            if old:
                entry.update(published_parsed=find_date(old["date"]), summary=old["summary"])
            else:
                time.sleep(1)
                article = fetch(link, "text/html")[0].decode("utf-8", "replace")
                stamp = re.search(r"datePublished\"[^>]{0,40}?content=\"([^\"]+)", article)
                about = re.search(r"<meta[^>]+name=\"description\"[^>]+content=\"([^\"]+)", article) or re.search(r"itemprop=\"articleBody\"[^>]*>(.*?)</div>", article, re.S)
                entry.update(published_parsed=find_date(stamp and stamp[1]), summary=about[1] if about else "")
        entries.append(feedparser.FeedParserDict(entry))
    return entries


def topics_for(source, title, summary, topics):
    return tag(f"{title} {summary}", topics, source["group"]) or source.get("default", [])


def collect_source(source, topics, known):
    time.sleep(source.get("wait", 0))  # keeps requests to the same server apart
    status = {"id": source["id"], "name": source["name"], "group": source["group"], "home": source["home"], "ok": False}
    errors, tried = [], []

    def attempt(urls):
        for url in urls:
            if url in tried:
                continue
            tried.append(url)
            try:
                entries = read_feed(url)
                if entries:
                    return url, entries
                errors.append("no items in feed")
            except Exception as error:  # one bad source must not stop the run
                errors.append(reason(error))
        return None, []

    url, entries = attempt(source.get("feeds", []))
    if not entries and source.get("page"):
        try:
            url, entries = source["page"]["url"], read_page(source["page"], known)
            if not entries:
                errors.append("no items found on the news page")
        except Exception as error:
            errors.append(f"news page: {reason(error)}")
    elif not entries:
        try:
            url, entries = attempt(discover(source["home"]))
        except Exception as error:
            errors.append(f"home page: {reason(error)}")
    for number in range(2, source.get("pages", 1) + 1 if entries else 0):  # older pages of a busy WordPress feed
        try:
            entries += read_feed(f"{url}?paged={number}")
        except Exception:
            break
    if not entries:
        status["error"] = "; ".join(dict.fromkeys(errors))[:240]
        return status, []

    items = []
    for entry in entries[:MAX_PER_SOURCE]:
        link = safe_link(entry.get("link"))
        stamp = entry.get("published_parsed") or entry.get("updated_parsed")
        if not link or not stamp:
            continue
        when = dt.datetime.fromtimestamp(calendar.timegm(stamp), dt.timezone.utc)
        if when > NOW + dt.timedelta(days=1) or when < NOW - dt.timedelta(days=KEEP_DAYS):
            continue
        title = plain(entry.title, 260)
        summary = tidy(plain(entry.get("summary")), title)
        tags = topics_for(source, title, summary, topics)
        if not tags and not source["focused"]:
            continue
        if source.get("require") and not re.search(source["require"], f"{title} {summary}", re.I):
            continue
        # "AI" alone is too broad for general outlets.
        if source["group"] == "news" and not set(tags) - {"ai-governance", "cyber"}:
            continue
        items.append({
            "id": item_key(link), "title": title, "link": link, "date": when.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "summary": "" if summary == title else summary, "source": source["id"], "name": source["name"],
            "group": source["group"], "topics": tags,
        })
    status.update(ok=True, feed=url, found=len(entries), relevant=len(items))
    return status, items


def words(title):
    stop = {"the", "a", "an", "of", "and", "to", "in", "on", "for", "with", "at", "by", "from", "as", "is", "are", "its", "new", "un"}
    return {w for w in re.findall(r"[a-z0-9]+", title.lower()) if w not in stop and len(w) > 1}


def same_story(a, b):
    mine, theirs = words(a["title"]), words(b["title"])
    shared = len(mine & theirs)
    return shared >= 3 and shared / max(1, len(mine | theirs)) >= 0.35


def score(item, peers, weights):
    tags = set(item["topics"]) - {"defence-tech"}
    if not tags:
        return 0  # equipment news stays below the monitor's own subjects
    value = weights.get(item["source"], 1) * 2
    if "ai-military" in tags:
        value += 4
    if "ai-governance" in tags and tags & {"nuclear", "conventional", "cbw", "cyber", "ihl", "law", "disarmament", "space-missiles", "dual-use"}:
        value += 2
    value += min(len(tags - {"ai-governance"}), 3)
    others = {p["source"] for p in peers if p["source"] != item["source"] and same_story(item, p)}
    return value + 2 * len(others)


def monday(day):
    return day - dt.timedelta(days=day.weekday())


def build_brief(start, items, weights):
    end = start + dt.timedelta(days=6)
    week = [i for i in items if i["topics"] and start.isoformat() <= i["date"][:10] <= end.isoformat()]
    if not week:
        return None
    ranked = sorted(week, key=lambda i: (score(i, week, weights), i["date"]), reverse=True)
    leading, used = [], {}
    for item in ranked:
        if item["group"] == "papers" or item["topics"] == ["defence-tech"] or used.get(item["source"], 0) >= 2:
            continue
        if any(same_story(item, chosen) for chosen in leading):
            continue
        leading.append(item)
        used[item["source"]] = used.get(item["source"], 0) + 1
        if len(leading) == 6:
            break
    lead_ids = {i["id"] for i in leading}
    sections = {g: [i for i in ranked if i["group"] == g and i["id"] not in lead_ids][:12] for g in GROUPS}
    counts = {}
    for item in week:
        for t in item["topics"]:
            counts[t] = counts.get(t, 0) + 1
    year, number, _ = start.isocalendar()
    return {
        "id": f"{year}-W{number:02d}", "start": start.isoformat(), "end": end.isoformat(),
        "updated": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "total": len(week),
        "sources": len({i["source"] for i in week}), "topics": counts, "leading": leading, "sections": sections,
    }


def main():
    config = load(DATA / "sources.json", None)
    topics = compile_topics(load(DATA / "topics.json", None))
    weights = {s["id"]: s["weight"] for s in config["feeds"]}

    sources = {s["id"]: s for s in config["feeds"]}
    known = {i["id"]: i for i in load(DATA / "monitor.json", {}).get("items", [])}

    with futures.ThreadPoolExecutor(8) as pool:
        results = list(pool.map(lambda s: collect_source(s, topics, known), config["feeds"]))

    working = sum(status["ok"] for status, _ in results)
    if not working:
        print("No source could be read; keeping the existing data.", file=sys.stderr)
        for status, _ in results:
            print(status["id"], status.get("error"), file=sys.stderr)
        return 1

    cutoff = (NOW - dt.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    merged = {key: i for key, i in known.items() if i["date"][:10] >= cutoff and i["source"] in weights}
    for _, found in results:
        for item in found:
            merged[item["id"]] = item
    for item in merged.values():  # older items pick up topics added since they were collected
        item["topics"] = topics_for(sources[item["source"]], item["title"], item["summary"], topics)
    items, kept = [], {}
    for item in sorted(merged.values(), key=lambda i: i["date"], reverse=True):
        kept[item["source"]] = kept.get(item["source"], 0) + 1
        if item["group"] != "news" or kept[item["source"]] <= KEEP_PER_NEWS_SOURCE:
            items.append(item)
    save(DATA / "monitor.json", {"updated": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items})

    # Rebuild this week and last week. Older briefs stay as they were written.
    this_week = monday(NOW.date())
    first_run = not any((DATA / "briefs").glob("20*.json"))
    for back in range(6 if first_run else 2):
        brief = build_brief(this_week - dt.timedelta(weeks=back), items, weights)
        if brief:
            save(DATA / "briefs" / f"{brief['id']}.json", brief)
    index = []
    for path in sorted((DATA / "briefs").glob("20*.json"), reverse=True):
        brief = load(path, {})
        index.append({k: brief[k] for k in ("id", "start", "end", "total")})
    save(DATA / "briefs" / "index.json", index)

    save(DATA / "source-status.json", {"checked": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "feeds": [s for s, _ in results]})
    print(f"{working} of {len(results)} sources read, {len(items)} items kept.")
    return 0


if __name__ == "__main__":
    started = time.time()
    code = main()
    print(f"Finished in {time.time() - started:.0f}s")
    sys.exit(code)
