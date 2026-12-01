"""English Wikipedia Infobox cricketer fetcher & parser (CC BY-SA 4.0)."""

from __future__ import annotations

import hashlib
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from auction_pipeline.statistics.aggregator import CareerBaseline

WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php"
WIKIPEDIA_LICENCE = "CC-BY-SA-4.0"

COUNTRY_NAME_TO_CODE: dict[str, str] = {
    "india": "IND",
    "australia": "AUS",
    "england": "ENG",
    "south africa": "SA",
    "new zealand": "NZ",
    "pakistan": "PAK",
    "sri lanka": "SL",
    "west indies": "WI",
    "bangladesh": "BAN",
    "afghanistan": "AFG",
    "zimbabwe": "ZIM",
    "ireland": "IRE",
    "scotland": "SCO",
    "netherlands": "NED",
}

DEFAULT_LEGENDS_TITLES: tuple[str, ...] = (
    "Don Bradman",
    "Sachin Tendulkar",
    "Viv Richards",
    "Garfield Sobers",
    "Imran Khan",
    "Kapil Dev",
    "Wasim Akram",
    "Shane Warne",
    "Muttiah Muralitharan",
    "Glenn McGrath",
    "Jacques Kallis",
    "Brian Lara",
    "Ricky Ponting",
    "Kumar Sangakkara",
    "Adam Gilchrist",
    "AB de Villiers",
    "Dale Steyn",
    "Rahul Dravid",
    "Anil Kumble",
    "Sunil Gavaskar",
    "Malcolm Marshall",
    "Curtly Ambrose",
    "Waqar Younis",
    "Ian Botham",
    "Richard Hadlee",
    "Virat Kohli",
    "MS Dhoni",
    "Jasprit Bumrah",
    "Steve Smith (cricketer)",
    "Mitchell Starc",
    "Ben Stokes",
    "Ravindra Jadeja",
    "Joe Root",
    "Kane Williamson",
    "Pat Cummins",
    "Rashid Khan",
)

_REF_RE = re.compile(r"<ref[^>]*>.*?</ref>|<ref[^>]*/>", re.DOTALL | re.IGNORECASE)
_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
_WIKILINK_RE = re.compile(r"\[\[([^|\]]+\|)?([^\]]+)\]\]")
_BIRTH_DATE_RE = re.compile(
    r"\{\{\s*(?:birth[_ ]date(?:[_ ]and[_ ]age)?)\s*\|\s*(?:df=yes\|)?(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})",
    re.IGNORECASE,
)


@dataclass
class WikipediaPlayerProfile:
    """Structured historical cricketer profile and baselines parsed from Wikipedia wikitext."""

    page_id: str
    page_title: str
    canonical_name: str
    country_code: str | None
    date_of_birth: date | None
    primary_role: str
    batting_style: str | None
    bowling_style: str | None
    international_status: str
    revision_timestamp: datetime
    checksum: str
    raw_wikitext: str
    baselines: list[CareerBaseline] = field(default_factory=list)


def _strip_wikitext(raw: str) -> str:
    text = _COMMENT_RE.sub("", raw)
    text = _REF_RE.sub("", text)
    text = re.sub(r"\{\{\s*efn\|[^}]*\}\}", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\{\{\s*(?:ubl|plainlist|flatlist)\|([^}]+)\}\}", r"\1", text, flags=re.IGNORECASE)
    text = text.replace("|", ", ")
    text = _WIKILINK_RE.sub(r"\2", text)
    text = re.sub(r"\{\{nowrap\|([^}]+)\}\}", r"\1", text, flags=re.IGNORECASE)
    text = re.sub(r"<br\s*/?>", " ", text, flags=re.IGNORECASE)
    text = text.replace("'''", "").replace("''", "").replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", text).strip()


def _extract_infobox_block(wikitext: str) -> str | None:
    match = re.search(r"\{\{\s*Infobox cricketer\b", wikitext, re.IGNORECASE)
    if not match:
        return None
    start = match.start()
    depth = 0
    i = start
    n = len(wikitext)
    while i < n - 1:
        two = wikitext[i : i + 2]
        if two == "{{":
            depth += 1
            i += 2
            continue
        if two == "}}":
            depth -= 1
            i += 2
            if depth == 0:
                return wikitext[start:i]
            continue
        i += 1
    return None


def _split_top_level_params(infobox_block: str) -> dict[str, str]:
    inner = infobox_block[2:-2]
    fields: list[str] = []
    buf: list[str] = []
    brace_depth = 0
    bracket_depth = 0
    i = 0
    n = len(inner)
    while i < n:
        two = inner[i : i + 2]
        if two == "{{":
            brace_depth += 1
            buf.append(two)
            i += 2
            continue
        if two == "}}":
            brace_depth = max(0, brace_depth - 1)
            buf.append(two)
            i += 2
            continue
        if two == "[[":
            bracket_depth += 1
            buf.append(two)
            i += 2
            continue
        if two == "]]":
            bracket_depth = max(0, bracket_depth - 1)
            buf.append(two)
            i += 2
            continue
        ch = inner[i]
        if ch == "|" and brace_depth == 0 and bracket_depth == 0:
            fields.append("".join(buf))
            buf = []
        else:
            buf.append(ch)
        i += 1
    if buf:
        fields.append("".join(buf))

    params: dict[str, str] = {}
    for entry in fields[1:]:
        if "=" not in entry:
            continue
        key, value = entry.split("=", 1)
        k = key.strip().lower()
        v = value.strip()
        if k and v:
            params[k] = v
    return params


def _parse_int(val: str | None) -> int | None:
    if not val:
        return None
    cleaned = _strip_wikitext(val).replace(",", "")
    m = re.search(r"-?\d+", cleaned)
    return int(m.group(0)) if m else None


def _parse_top_score(val: str | None) -> tuple[int | None, bool | None]:
    if not val:
        return None, None
    cleaned = _strip_wikitext(val).replace(",", "")
    m = re.search(r"(\d+)(\*?)", cleaned)
    if not m:
        return None, None
    return int(m.group(1)), m.group(2) == "*"


def _parse_pair(val: str | None) -> tuple[int | None, int | None]:
    if not val:
        return None, None
    cleaned = _strip_wikitext(val).replace(",", "")
    m = re.search(r"(\d+)\s*/\s*(\d+)", cleaned)
    if not m:
        return None, None
    return int(m.group(1)), int(m.group(2))


def _map_role(raw_role: str | None, params: dict[str, str]) -> str:
    text = _strip_wikitext(raw_role or "").lower()
    if "wicket" in text or "keeper" in text:
        return "WICKETKEEPER"
    if "all-round" in text or "all round" in text:
        return "ALL_ROUNDER"
    if "bowl" in text and "bat" not in text:
        return "BOWLER"
    if "bat" in text:
        return "BATTER"

    # Fallback inference from Test/ODI totals in infobox if role text is absent.
    wickets = _parse_int(params.get("wickets1")) or _parse_int(params.get("wickets2")) or 0
    runs = _parse_int(params.get("runs1")) or _parse_int(params.get("runs2")) or 0
    if wickets >= 50 and runs >= 1500:
        return "ALL_ROUNDER"
    if wickets >= 50 and runs < 1500:
        return "BOWLER"
    return "BATTER"


def _map_country(raw_country: str | None) -> str | None:
    if not raw_country:
        return None
    cleaned = _strip_wikitext(raw_country).lower()
    for name, code in COUNTRY_NAME_TO_CODE.items():
        if name in cleaned:
            return code
    return None


def _map_column_format(label: str | None) -> str | None:
    text = _strip_wikitext(label or "").lower()
    if text in {"test", "tests"}:
        return "TEST"
    if text in {"odi", "odis"}:
        return "ODI"
    if text in {"t20i", "t20is"}:
        return "T20I"
    return None


def _parse_cutoff_date(params: dict[str, str], revision_ts: datetime) -> date:
    raw_date = _strip_wikitext(params.get("date") or "")
    raw_year = _parse_int(params.get("year"))
    if raw_date:
        for fmt in ("%d %B %Y", "%B %d, %Y", "%Y-%m-%d"):
            try:
                return datetime.strptime(
                    f"{raw_date} {raw_year}" if raw_year and str(raw_year) not in raw_date else raw_date,
                    fmt,
                ).date()
            except ValueError:
                continue
    return revision_ts.date()


def parse_wikipedia_cricketer_wikitext(
    *,
    page_id: str,
    page_title: str,
    wikitext: str,
    revision_timestamp: datetime,
) -> WikipediaPlayerProfile | None:
    """Parse an English Wikipedia {{Infobox cricketer}} page into a structured profile."""
    infobox = _extract_infobox_block(wikitext)
    if not infobox:
        return None

    params = _split_top_level_params(infobox)
    canonical_name = _strip_wikitext(params.get("fullname") or params.get("name") or page_title)
    # Strip trailing disambiguators like " (cricketer)" if name came from page_title
    canonical_name = re.sub(r"\s*\(cricketer\)\s*$", "", canonical_name, flags=re.IGNORECASE).strip()

    dob: date | None = None
    dob_match = _BIRTH_DATE_RE.search(params.get("birth_date", ""))
    if dob_match:
        try:
            dob = date(
                int(dob_match.group(1)),
                int(dob_match.group(2)),
                int(dob_match.group(3)),
            )
        except ValueError:
            dob = None

    cutoff_date = _parse_cutoff_date(params, revision_timestamp)
    country_code = _map_country(params.get("country") or params.get("international"))
    primary_role = _map_role(params.get("role"), params)
    batting_style = _strip_wikitext(params["batting"]) if "batting" in params else None
    bowling_style = _strip_wikitext(params["bowling"]) if "bowling" in params else None

    last_year_keys = (
        "last_test_year",
        "last_odi_year",
        "last_t20i_year",
        "lasttestyear",
        "lastodiyear",
        "lastt20year",
    )
    debut_year_keys = (
        "test_debut_year",
        "odi_debut_year",
        "t20i_debut_year",
        "testdebutyear",
        "odidebutyear",
        "t20debutyear",
    )
    last_years = [
        y
        for k in last_year_keys
        if (y := _parse_int(params.get(k))) is not None
    ]
    debut_years = [
        y
        for k in debut_year_keys
        if (y := _parse_int(params.get(k))) is not None
    ]
    span_text = _strip_wikitext(
        params.get("international_span") or params.get("internationalspan") or ""
    )
    span_years = [int(y) for y in re.findall(r"\b(1[89]\d{2}|20\d{2})\b", span_text)]
    span_open = "present" in span_text.lower()

    if "death_date" in params or "died" in params:
        intl_status = "RETIRED"
    elif not span_open and len(span_years) >= 2 and span_years[-1] < revision_timestamp.year - 1:
        intl_status = "RETIRED"
    elif last_years and len(last_years) >= max(1, len(debut_years)) and max(last_years) < revision_timestamp.year - 1:
        intl_status = "RETIRED"
    elif last_years and len(last_years) < len(debut_years):
        intl_status = "PARTIAL_RETIRED"
    elif debut_years or span_years:
        intl_status = "ACTIVE"
    else:
        intl_status = "UNKNOWN"

    baselines: list[CareerBaseline] = []
    for idx in ("1", "2", "3", "4"):
        fmt_code = _map_column_format(params.get(f"column{idx}"))
        if not fmt_code:
            continue
        matches = _parse_int(params.get(f"matches{idx}"))
        runs = _parse_int(params.get(f"runs{idx}"))
        wickets = _parse_int(params.get(f"wickets{idx}")) or 0
        if matches is None or runs is None:
            continue

        top_score, top_no = _parse_top_score(params.get(f"top score{idx}"))
        hundreds, fifties = _parse_pair(params.get(f"100s/50s{idx}"))
        catches, stumpings = _parse_pair(params.get(f"catches/stumpings{idx}"))
        five_w = _parse_int(params.get(f"fivefor{idx}")) or 0
        ten_w = _parse_int(params.get(f"tenfor{idx}")) or 0
        deliveries = _parse_int(params.get(f"deliveries{idx}"))

        # Estimate innings/not_outs accurately when batting average is present in infobox
        # so aggregate_career_stats computes matching averages without fabricating innings.
        bat_avg_str = _strip_wikitext(params.get(f"bat avg{idx}") or "")
        bat_avg_match = re.search(r"(\d+(?:\.\d+)?)", bat_avg_str)
        estimated_dismissals = (
            max(1, round(runs / float(bat_avg_match.group(1))))
            if bat_avg_match and float(bat_avg_match.group(1)) > 0 and runs > 0
            else 0
        )

        bowl_avg_str = _strip_wikitext(params.get(f"bowl avg{idx}") or "")
        bowl_avg_match = re.search(r"(\d+(?:\.\d+)?)", bowl_avg_str)
        runs_conceded = (
            round(wickets * float(bowl_avg_match.group(1)))
            if bowl_avg_match and wickets > 0
            else None
        )

        # Extract format-specific career start/end years when present.
        fmt_lower = fmt_code.lower()
        start_yr = _parse_int(
            params.get(f"{fmt_lower}_debut_year") or params.get(f"{fmt_lower}debutyear")
        )
        end_yr = _parse_int(
            params.get(f"last_{fmt_lower}_year") or params.get(f"last{fmt_lower}year")
        )
        if start_yr is None and span_years:
            start_yr = span_years[0]
        if end_yr is None:
            if intl_status == "ACTIVE" or span_open:
                end_yr = revision_timestamp.year
            elif span_years and len(span_years) >= 2:
                end_yr = span_years[-1]

        baselines.append(
            CareerBaseline(
                player_id=page_id,
                format_code=fmt_code,
                cutoff_date=cutoff_date,
                source_name="wikipedia_infobox",
                matches=matches,
                innings_batted=estimated_dismissals,
                not_outs=0,
                runs_scored=runs,
                highest_score=top_score,
                highest_score_not_out=top_no,
                hundreds=hundreds or 0,
                fifties=fifties or 0,
                balls_bowled=deliveries,
                runs_conceded=runs_conceded,
                wickets=wickets,
                five_wickets=five_w,
                ten_wickets=ten_w,
                catches=catches or 0,
                stumpings=stumpings or 0,
                career_start_date=date(start_yr, 1, 1) if start_yr else None,
                career_end_date=date(end_yr, 12, 31) if end_yr else None,
                is_complete_up_to_cutoff=True,
            )
        )

    checksum = hashlib.sha256(wikitext.encode("utf-8")).hexdigest()
    return WikipediaPlayerProfile(
        page_id=page_id,
        page_title=page_title,
        canonical_name=canonical_name,
        country_code=country_code,
        date_of_birth=dob,
        primary_role=primary_role,
        batting_style=batting_style,
        bowling_style=bowling_style,
        international_status=intl_status,
        revision_timestamp=revision_timestamp,
        checksum=checksum,
        raw_wikitext=wikitext,
        baselines=baselines,
    )


def fetch_wikipedia_profiles(
    titles: list[str] | tuple[str, ...], batch_size: int = 25, timeout_seconds: int = 30
) -> list[WikipediaPlayerProfile]:
    """Fetch cricketer wikitext pages via the official MediaWiki API in batches."""
    profiles: list[WikipediaPlayerProfile] = []
    title_list = list(titles)

    for start in range(0, len(title_list), batch_size):
        if start > 0:
            time.sleep(0.4)
        batch = title_list[start : start + batch_size]
        query = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": "|".join(batch),
                "prop": "revisions",
                "rvprop": "content|timestamp",
                "rvslots": "main",
                "redirects": "1",
                "format": "json",
                "formatversion": "2",
            }
        )
        req = urllib.request.Request(
            f"{WIKIPEDIA_API_URL}?{query}",
            headers={"User-Agent": "AuctionArenaDataPipeline/0.2 (educational cricket project)"},
        )
        data: dict[str, Any] | None = None
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                break
            except urllib.error.HTTPError as exc:
                if exc.code in (429, 503) and attempt < 3:
                    retry_after = exc.headers.get("Retry-After") if exc.headers else None
                    delay = float(retry_after) if retry_after and retry_after.isdigit() else (2.0 * (2**attempt))
                    time.sleep(min(delay, 15.0))
                    continue
                raise
            except TimeoutError:
                if attempt == 3:
                    raise
                time.sleep(1.5)
        assert data is not None

        for page in (data.get("query") or {}).get("pages") or []:
            if page.get("missing"):
                continue
            revs = page.get("revisions") or []
            if not revs:
                continue
            rev = revs[0]
            content = ((rev.get("slots") or {}).get("main") or {}).get("content")
            ts_str = rev.get("timestamp")
            if not content or not ts_str:
                continue
            ts = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
            parsed = parse_wikipedia_cricketer_wikitext(
                page_id=str(page["pageid"]),
                page_title=str(page["title"]),
                wikitext=content,
                revision_timestamp=ts,
            )
            if parsed:
                profiles.append(parsed)

    return profiles
