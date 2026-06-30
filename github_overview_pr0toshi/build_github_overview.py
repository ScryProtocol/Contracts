#!/usr/bin/env python3
"""Build a polished GitHub overview PDF for a public profile."""

from __future__ import annotations

import calendar
import json
import math
import os
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
from urllib.parse import quote

import requests
from weasyprint import HTML


LOGIN = "pr0toshi"
ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
DATA_PATH = ROOT / f"{LOGIN}_github_data.json"
HTML_PATH = ROOT / f"{LOGIN}_github_overview.html"
PDF_PATH = ROOT / f"{LOGIN}_github_overview.pdf"
AS_OF = datetime(2026, 6, 1, 15, 20, 33, tzinfo=timezone.utc)

GITHUB_API = "https://api.github.com"
GITHUB_GRAPHQL = "https://api.github.com/graphql"

COLORS = {
    "ink": "#111827",
    "muted": "#64748b",
    "paper": "#f7f8fb",
    "panel": "#ffffff",
    "line": "#dbe3ef",
    "green": "#2f9e44",
    "blue": "#2563eb",
    "teal": "#0891b2",
    "amber": "#d97706",
    "red": "#dc2626",
    "violet": "#7c3aed",
}

LANGUAGE_COLORS = {
    "Solidity": "#AA6746",
    "JavaScript": "#f1e05a",
    "TypeScript": "#3178c6",
    "C++": "#f34b7d",
    "HTML": "#e34c26",
    "Markdown": "#083fa1",
    "CSS": "#563d7c",
    "Python": "#3572A5",
    "Shell": "#89e051",
    "Rust": "#dea584",
    "Go": "#00ADD8",
}


class GithubClient:
    def __init__(self) -> None:
        token = os.environ.get("GITHUB_TOKEN") or self._gh_token()
        self.session = requests.Session()
        self.session.headers.update(
            {
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "codex-github-overview",
            }
        )
        if token:
            self.session.headers["Authorization"] = f"Bearer {token.strip()}"

    @staticmethod
    def _gh_token() -> str:
        try:
            return subprocess.check_output(
                ["gh", "auth", "token"], text=True, stderr=subprocess.DEVNULL
            ).strip()
        except Exception:
            return ""

    def get(self, path: str, params: dict | None = None) -> dict | list:
        url = path if path.startswith("http") else f"{GITHUB_API}{path}"
        response = self.session.get(url, params=params, timeout=30)
        response.raise_for_status()
        return response.json()

    def get_paginated(self, path: str, params: dict | None = None) -> list:
        url = path if path.startswith("http") else f"{GITHUB_API}{path}"
        results: list = []
        while url:
            response = self.session.get(url, params=params, timeout=30)
            response.raise_for_status()
            page = response.json()
            if isinstance(page, list):
                results.extend(page)
            else:
                results.append(page)
            url = response.links.get("next", {}).get("url")
            params = None
        return results

    def graphql(self, query: str, variables: dict) -> dict:
        response = self.session.post(
            GITHUB_GRAPHQL,
            json={"query": query, "variables": variables},
            timeout=45,
        )
        response.raise_for_status()
        payload = response.json()
        if payload.get("errors"):
            raise RuntimeError(json.dumps(payload["errors"], indent=2))
        return payload["data"]


def parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def human_date(value: str | datetime | None, with_year: bool = True) -> str:
    if not value:
        return "n/a"
    dt = parse_dt(value) if isinstance(value, str) else value
    if not dt:
        return "n/a"
    fmt = "%b %-d, %Y" if with_year else "%b %-d"
    try:
        return dt.strftime(fmt)
    except ValueError:
        return dt.strftime("%b %d, %Y" if with_year else "%b %d")


def compact_int(value: int | float | None) -> str:
    value = int(value or 0)
    if value >= 1_000_000:
        return f"{value / 1_000_000:.1f}M"
    if value >= 1_000:
        return f"{value / 1_000:.1f}K"
    return str(value)


def pct(part: int | float, total: int | float) -> str:
    if not total:
        return "0%"
    return f"{part / total * 100:.0f}%"


def safe_text(value: object) -> str:
    if value is None:
        return ""
    return escape(str(value))


def fetch_data() -> dict:
    client = GithubClient()
    profile = client.get(f"/users/{LOGIN}")
    repos = client.get_paginated(
        f"/users/{LOGIN}/repos",
        {"per_page": 100, "type": "owner", "sort": "pushed"},
    )
    gists = client.get_paginated(f"/users/{LOGIN}/gists", {"per_page": 100})
    orgs = client.get(f"/users/{LOGIN}/orgs")
    events = client.get(f"/users/{LOGIN}/events/public", {"per_page": 100})

    languages: dict[str, dict[str, int]] = {}
    for repo in repos:
        languages[repo["full_name"]] = client.get(f"/repos/{repo['full_name']}/languages")

    search_totals = {
        "public_prs_authored": client.get(
            "/search/issues",
            {"q": f"author:{LOGIN} type:pr is:public", "per_page": 1},
        )["total_count"],
        "public_issues_authored": client.get(
            "/search/issues",
            {"q": f"author:{LOGIN} type:issue is:public", "per_page": 1},
        )["total_count"],
        "public_commits_authored": client.get(
            "/search/commits",
            {"q": f"author:{LOGIN} is:public", "per_page": 1},
        )["total_count"],
    }
    recent_prs = client.get(
        "/search/issues",
        {
            "q": f"author:{LOGIN} type:pr is:public",
            "sort": "updated",
            "order": "desc",
            "per_page": 10,
        },
    )["items"]

    avatar_path = ASSETS / "avatar.png"
    avatar_response = client.session.get(profile["avatar_url"], timeout=30)
    avatar_response.raise_for_status()
    avatar_path.write_bytes(avatar_response.content)

    years_query = """
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionYears
        }
      }
    }
    """
    contribution_years = client.graphql(years_query, {"login": LOGIN})["user"][
        "contributionsCollection"
    ]["contributionYears"]

    year_query = """
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                color
                contributionLevel
                weekday
              }
            }
          }
          totalCommitContributions
          totalIssueContributions
          totalPullRequestContributions
          totalPullRequestReviewContributions
          totalRepositoryContributions
          restrictedContributionsCount
          totalRepositoriesWithContributedCommits
          totalRepositoriesWithContributedIssues
          totalRepositoriesWithContributedPullRequests
          totalRepositoriesWithContributedPullRequestReviews
          commitContributionsByRepository(maxRepositories: 100) {
            contributions { totalCount }
            repository {
              nameWithOwner
              url
              isPrivate
              stargazerCount
              forkCount
              primaryLanguage { name color }
            }
          }
          pullRequestContributionsByRepository(maxRepositories: 100) {
            contributions { totalCount }
            repository {
              nameWithOwner
              url
              isPrivate
              stargazerCount
              forkCount
              primaryLanguage { name color }
            }
          }
          issueContributionsByRepository(maxRepositories: 100) {
            contributions { totalCount }
            repository {
              nameWithOwner
              url
              isPrivate
              stargazerCount
              forkCount
              primaryLanguage { name color }
            }
          }
          pullRequestReviewContributionsByRepository(maxRepositories: 100) {
            contributions { totalCount }
            repository {
              nameWithOwner
              url
              isPrivate
              stargazerCount
              forkCount
              primaryLanguage { name color }
            }
          }
        }
      }
    }
    """

    created_at = parse_dt(profile["created_at"]) or AS_OF
    contributions = {}
    for year in sorted(contribution_years):
        start = max(datetime(year, 1, 1, tzinfo=timezone.utc), created_at)
        end = min(datetime(year, 12, 31, 23, 59, 59, tzinfo=timezone.utc), AS_OF)
        if start > end:
            continue
        data = client.graphql(
            year_query,
            {
                "login": LOGIN,
                "from": start.isoformat().replace("+00:00", "Z"),
                "to": end.isoformat().replace("+00:00", "Z"),
            },
        )["user"]["contributionsCollection"]
        contributions[str(year)] = data

    return {
        "generated_at": AS_OF.isoformat(),
        "profile": profile,
        "repos": repos,
        "languages": languages,
        "gists": gists,
        "orgs": orgs,
        "events": events,
        "search_totals": search_totals,
        "recent_prs": recent_prs,
        "contribution_years": sorted(contribution_years),
        "contributions": contributions,
        "sources": [
            f"https://api.github.com/users/{LOGIN}",
            f"https://api.github.com/users/{LOGIN}/repos",
            "https://api.github.com/graphql",
            "https://api.github.com/search/issues",
            "https://api.github.com/search/commits",
        ],
    }


def contribution_days(contributions: dict) -> list[dict]:
    days: list[dict] = []
    for year in sorted(contributions):
        calendar_data = contributions[year]["contributionCalendar"]
        for week in calendar_data["weeks"]:
            for day in week["contributionDays"]:
                date_value = datetime.fromisoformat(day["date"]).date()
                if date_value <= AS_OF.date():
                    days.append(day)
    dedup: dict[str, dict] = {}
    for day in days:
        dedup[day["date"]] = day
    return [dedup[key] for key in sorted(dedup)]


def compute_summary(data: dict) -> dict:
    profile = data["profile"]
    repos = data["repos"]
    contributions = data["contributions"]
    days = contribution_days(contributions)

    totals = {
        "calendar": 0,
        "commits": 0,
        "issues": 0,
        "prs": 0,
        "reviews": 0,
        "repos": 0,
        "restricted": 0,
    }
    yearly = []
    repo_contributions: dict[str, dict] = {}
    hidden_repo_contribs = 0
    for year in sorted(contributions):
        item = contributions[year]
        calendar_total = item["contributionCalendar"]["totalContributions"]
        row = {
            "year": int(year),
            "total": calendar_total,
            "commits": item["totalCommitContributions"],
            "prs": item["totalPullRequestContributions"],
            "issues": item["totalIssueContributions"],
            "reviews": item["totalPullRequestReviewContributions"],
            "repos": item["totalRepositoryContributions"],
            "restricted": item["restrictedContributionsCount"],
        }
        yearly.append(row)
        totals["calendar"] += calendar_total
        totals["commits"] += row["commits"]
        totals["prs"] += row["prs"]
        totals["issues"] += row["issues"]
        totals["reviews"] += row["reviews"]
        totals["repos"] += row["repos"]
        totals["restricted"] += row["restricted"]

        for field, label in [
            ("commitContributionsByRepository", "commits"),
            ("pullRequestContributionsByRepository", "prs"),
            ("issueContributionsByRepository", "issues"),
            ("pullRequestReviewContributionsByRepository", "reviews"),
        ]:
            for contribution in item.get(field, []):
                count = contribution["contributions"]["totalCount"]
                repo = contribution["repository"]
                if repo["isPrivate"]:
                    hidden_repo_contribs += count
                    continue
                name = repo["nameWithOwner"]
                existing = repo_contributions.setdefault(
                    name,
                    {
                        "name": name,
                        "url": repo["url"],
                        "language": (repo.get("primaryLanguage") or {}).get("name"),
                        "stars": repo["stargazerCount"],
                        "forks": repo["forkCount"],
                        "commits": 0,
                        "prs": 0,
                        "issues": 0,
                        "reviews": 0,
                        "total": 0,
                    },
                )
                existing[label] += count
                existing["total"] += count

    active_days = [day for day in days if day["contributionCount"] > 0]
    best_day = max(days, key=lambda item: item["contributionCount"], default=None)

    monthly_counts: dict[str, int] = defaultdict(int)
    for day in days:
        monthly_counts[day["date"][:7]] += day["contributionCount"]
    if monthly_counts:
        best_month_key, best_month_count = max(monthly_counts.items(), key=lambda item: item[1])
    else:
        best_month_key, best_month_count = "", 0

    longest_streak = 0
    current_streak = 0
    previous_date = None
    for day in days:
        date_value = datetime.fromisoformat(day["date"]).date()
        count = day["contributionCount"]
        if count > 0:
            if previous_date is None or date_value == previous_date + timedelta(days=1):
                current_streak += 1
            else:
                current_streak = 1
            longest_streak = max(longest_streak, current_streak)
            previous_date = date_value
        else:
            current_streak = 0
            previous_date = None

    language_bytes_all: Counter = Counter()
    language_bytes_sources: Counter = Counter()
    repo_by_name = {repo["full_name"]: repo for repo in repos}
    for full_name, langs in data["languages"].items():
        for lang, count in langs.items():
            language_bytes_all[lang] += count
            if not repo_by_name[full_name]["fork"]:
                language_bytes_sources[lang] += count

    now = AS_OF
    active_cutoff = now - timedelta(days=365)
    pushed_dates = [parse_dt(repo.get("pushed_at")) for repo in repos if repo.get("pushed_at")]
    last_public_push = max([dt for dt in pushed_dates if dt], default=None)

    source_repos = [repo for repo in repos if not repo["fork"]]
    fork_repos = [repo for repo in repos if repo["fork"]]
    active_repos = [
        repo
        for repo in repos
        if (parse_dt(repo.get("pushed_at")) or datetime.min.replace(tzinfo=timezone.utc))
        >= active_cutoff
    ]

    event_counts = Counter(event["type"] for event in data["events"])
    event_repos = Counter(event["repo"]["name"] for event in data["events"])
    recent_push_commits = 0
    for event in data["events"]:
        if event["type"] == "PushEvent":
            recent_push_commits += len(event.get("payload", {}).get("commits", []))

    created_by_year = Counter((parse_dt(repo["created_at"]) or now).year for repo in repos)
    pushed_by_year = Counter((parse_dt(repo["pushed_at"]) or now).year for repo in repos)

    return {
        "profile": profile,
        "repos": repos,
        "source_repos": source_repos,
        "fork_repos": fork_repos,
        "active_repos": active_repos,
        "last_public_push": last_public_push,
        "yearly": yearly,
        "totals": totals,
        "days": days,
        "active_days": len(active_days),
        "best_day": best_day,
        "best_month": {"month": best_month_key, "count": best_month_count},
        "longest_streak": longest_streak,
        "monthly_counts": dict(sorted(monthly_counts.items())),
        "repo_contributions": sorted(
            repo_contributions.values(), key=lambda item: item["total"], reverse=True
        ),
        "hidden_repo_contribs": hidden_repo_contribs,
        "language_bytes_all": language_bytes_all,
        "language_bytes_sources": language_bytes_sources,
        "event_counts": event_counts,
        "event_repos": event_repos,
        "recent_push_commits": recent_push_commits,
        "created_by_year": created_by_year,
        "pushed_by_year": pushed_by_year,
        "search_totals": data["search_totals"],
        "recent_prs": data["recent_prs"],
        "orgs": data["orgs"],
        "gists": data["gists"],
    }


def metric_card(label: str, value: str, detail: str = "", accent: str = "blue") -> str:
    return f"""
    <div class="metric metric-{accent}">
      <div class="metric-label">{safe_text(label)}</div>
      <div class="metric-value">{safe_text(value)}</div>
      <div class="metric-detail">{safe_text(detail)}</div>
    </div>
    """


def panel_stat(label: str, value: str, detail: str = "", accent: str = "blue") -> str:
    return f"""
    <div class="panel-stat panel-stat-{accent}">
      <div class="metric-label">{safe_text(label)}</div>
      <div class="panel-stat-value">{safe_text(value)}</div>
      <div class="metric-detail">{safe_text(detail)}</div>
    </div>
    """


def yearly_bars(yearly: list[dict]) -> str:
    max_total = max((row["total"] for row in yearly), default=1)
    rows = []
    for row in yearly:
        width = max(2, row["total"] / max_total * 100) if row["total"] else 1
        rows.append(
            f"""
            <div class="bar-row">
              <div class="bar-label">{row['year']}</div>
              <div class="bar-track"><div class="bar-fill" style="width:{width:.2f}%"></div></div>
              <div class="bar-value">{compact_int(row['total'])}</div>
            </div>
            """
        )
    return "\n".join(rows)


def month_label(month_key: str) -> str:
    if not month_key:
        return "n/a"
    year, month = month_key.split("-")
    return f"{calendar.month_abbr[int(month)]} {year}"


def recent_month_bars(monthly_counts: dict[str, int], months: int = 24) -> str:
    keys = sorted(monthly_counts)[-months:]
    max_count = max([monthly_counts[key] for key in keys], default=1)
    bars = []
    for key in keys:
        count = monthly_counts[key]
        height = 6 + (count / max_count * 74 if max_count else 0)
        label = calendar.month_abbr[int(key[-2:])][0]
        bars.append(
            f"""
            <div class="month-bar" title="{safe_text(key)}: {count}">
              <div class="month-bar-fill" style="height:{height:.1f}px"></div>
              <div class="month-bar-label">{label}</div>
            </div>
            """
        )
    return f"<div class=\"month-bars\">{''.join(bars)}</div>"


def contribution_mix(summary: dict) -> str:
    totals = summary["totals"]
    rows = [
        ("Commits", totals["commits"], COLORS["green"]),
        ("Pull requests", totals["prs"], COLORS["blue"]),
        ("Issues", totals["issues"], COLORS["amber"]),
        ("Reviews", totals["reviews"], COLORS["teal"]),
        ("Repositories", totals["repos"], COLORS["violet"]),
    ]
    max_value = max((value for _, value, _ in rows), default=1)
    html = []
    for label, value, color in rows:
        width = max(2, value / max_value * 100) if value else 1
        html.append(
            f"""
            <div class="mix-row">
              <div class="mix-label">{label}</div>
              <div class="mix-track"><div class="mix-fill" style="width:{width:.2f}%; background:{color}"></div></div>
              <div class="mix-value">{compact_int(value)}</div>
            </div>
            """
        )
    return "\n".join(html)


def language_legend(counter: Counter, limit: int = 8) -> str:
    total = sum(counter.values())
    if not total:
        return "<div class=\"empty\">No language byte data returned.</div>"
    rows = []
    for name, count in counter.most_common(limit):
        color = LANGUAGE_COLORS.get(name, COLORS["muted"])
        rows.append(
            f"""
            <div class="legend-row">
              <span class="swatch" style="background:{color}"></span>
              <span class="legend-name">{safe_text(name)}</span>
              <span class="legend-pct">{pct(count, total)}</span>
            </div>
            """
        )
    return "\n".join(rows)


def donut_svg(counter: Counter, size: int = 162) -> str:
    total = sum(counter.values())
    if not total:
        return ""
    radius = size / 2 - 12
    center = size / 2
    stroke = 20
    circumference = 2 * math.pi * radius
    offset = 0.0
    parts = []
    for name, count in counter.most_common(8):
        fraction = count / total
        dash = fraction * circumference
        color = LANGUAGE_COLORS.get(name, COLORS["muted"])
        parts.append(
            f"""
            <circle cx="{center}" cy="{center}" r="{radius}" fill="none"
              stroke="{color}" stroke-width="{stroke}"
              stroke-dasharray="{dash:.3f} {circumference - dash:.3f}"
              stroke-dashoffset="{-offset:.3f}" transform="rotate(-90 {center} {center})" />
            """
        )
        offset += dash
    top_name, top_value = counter.most_common(1)[0]
    return f"""
    <svg class="donut" width="{size}" height="{size}" viewBox="0 0 {size} {size}" role="img">
      <circle cx="{center}" cy="{center}" r="{radius}" fill="none" stroke="#e5edf6" stroke-width="{stroke}" />
      {''.join(parts)}
      <text x="{center}" y="{center - 4}" text-anchor="middle" class="donut-main">{pct(top_value, total)}</text>
      <text x="{center}" y="{center + 18}" text-anchor="middle" class="donut-sub">{safe_text(top_name[:13])}</text>
    </svg>
    """


def repo_table(repos: list[dict], limit: int = 12) -> str:
    rows = []
    for repo in repos[:limit]:
        pushed = human_date(repo.get("pushed_at"))
        repo_type = "Fork" if repo["fork"] else "Source"
        lang = repo.get("language") or "Mixed"
        desc = repo.get("description") or ""
        rows.append(
            f"""
            <tr>
              <td>
                <div class="repo-name">{safe_text(repo['name'])}</div>
                <div class="repo-desc">{safe_text(desc[:96])}</div>
              </td>
              <td>{safe_text(repo_type)}</td>
              <td>{safe_text(lang)}</td>
              <td class="num">{repo['stargazers_count']}</td>
              <td class="num">{repo['forks_count']}</td>
              <td>{safe_text(pushed)}</td>
            </tr>
            """
        )
    return "\n".join(rows)


def contribution_repo_table(repos: list[dict], limit: int = 10) -> str:
    rows = []
    for repo in repos[:limit]:
        lang = repo.get("language") or "Mixed"
        rows.append(
            f"""
            <tr>
              <td>
                <div class="repo-name">{safe_text(repo['name'])}</div>
                <div class="repo-desc">{safe_text(lang)} &middot; {repo['stars']} stars &middot; {repo['forks']} forks</div>
              </td>
              <td class="num">{repo['commits']}</td>
              <td class="num">{repo['prs']}</td>
              <td class="num">{repo['issues']}</td>
              <td class="num">{repo['reviews']}</td>
              <td class="num strong">{repo['total']}</td>
            </tr>
            """
        )
    return "\n".join(rows)


def event_summary(summary: dict) -> str:
    if not summary["event_counts"]:
        return "<div class=\"empty\">No recent public events returned.</div>"
    type_rows = []
    for event_type, count in summary["event_counts"].most_common(5):
        type_rows.append(
            f"<span class=\"pill\">{safe_text(event_type.replace('Event', ''))}: {count}</span>"
        )
    repo_rows = []
    for repo_name, count in summary["event_repos"].most_common(5):
        repo_rows.append(f"<span class=\"pill muted-pill\">{safe_text(repo_name)}: {count}</span>")
    return f"""
    <div class="pill-wrap">{''.join(type_rows)}</div>
    <div class="pill-wrap">{''.join(repo_rows)}</div>
    """


def recent_pr_rows(items: list[dict], limit: int = 6) -> str:
    rows = []
    for item in items[:limit]:
        repo_name = item["repository_url"].split("/repos/")[-1]
        rows.append(
            f"""
            <tr>
              <td>
                <div class="repo-name">#{item['number']} {safe_text(item['title'][:84])}</div>
                <div class="repo-desc">{safe_text(repo_name)}</div>
              </td>
              <td>{safe_text(item['state'].title())}</td>
              <td>{safe_text(human_date(item['updated_at']))}</td>
            </tr>
            """
        )
    return "\n".join(rows)


def render_heatmap(days: list[dict]) -> str:
    by_year: dict[str, list[dict]] = defaultdict(list)
    for day in days:
        by_year[day["date"][:4]].append(day)
    sections = []
    for year in sorted(by_year):
        year_days = by_year[year]
        rects = []
        cell = 6
        gap = 1.4
        previous_weekday = None
        week = 0
        for day in year_days:
            count = day["contributionCount"]
            weekday = int(day.get("weekday", 0))
            if previous_weekday is not None and weekday <= previous_weekday:
                week += 1
            previous_weekday = weekday
            if count == 0:
                color = "#edf2f7"
            elif count >= 12:
                color = "#216e39"
            elif count >= 6:
                color = "#30a14e"
            elif count >= 3:
                color = "#40c463"
            else:
                color = "#9be9a8"
            x = week * (cell + gap)
            y = weekday * (cell + gap)
            rects.append(
                f'<rect x="{x:.1f}" y="{y:.1f}" width="{cell}" height="{cell}" rx="1.4" fill="{color}" />'
            )
        width = 53 * (cell + gap)
        height = 7 * (cell + gap)
        sections.append(
            f"""
            <div class="year-heat">
              <div class="year-heat-label">{year}</div>
              <svg class="heat-svg" viewBox="0 0 {width:.1f} {height:.1f}" role="img">
                {''.join(rects)}
              </svg>
            </div>
            """
        )
    return "\n".join(sections)


def render_html(data: dict) -> str:
    summary = compute_summary(data)
    profile = summary["profile"]
    repos = summary["repos"]
    source_repos = summary["source_repos"]
    last_push = human_date(summary["last_public_push"])
    account_created = human_date(profile["created_at"])
    age_years = (AS_OF - (parse_dt(profile["created_at"]) or AS_OF)).days / 365.25
    org_names = ", ".join(org["login"] for org in summary["orgs"]) or "None listed"
    professional_summary = (
        "Ethereum and protocol-focused public development footprint across "
        "smart contracts, JavaScript tooling, C++ utilities, documentation, "
        "and open-source collaboration."
    )

    public_repo_url = f"https://github.com/{quote(LOGIN)}"
    active_repo_detail = f"{len(summary['active_repos'])} pushed in the last 12 months"
    source_detail = f"{len(source_repos)} source repos / {len(summary['fork_repos'])} forks"

    top_source_repos = sorted(
        source_repos,
        key=lambda repo: (
            repo["stargazers_count"],
            parse_dt(repo.get("pushed_at")) or datetime.min.replace(tzinfo=timezone.utc),
        ),
        reverse=True,
    )
    recent_repos = sorted(
        repos,
        key=lambda repo: parse_dt(repo.get("pushed_at")) or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )

    css = f"""
    @page {{
      size: A4;
      margin: 13mm;
      @bottom-right {{
        content: "pr0toshi GitHub overview - " counter(page);
        color: #7b8797;
        font-size: 8px;
      }}
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      background: {COLORS['paper']};
      color: {COLORS['ink']};
      font-family: "DejaVu Sans", Arial, sans-serif;
      font-size: 10.5px;
      line-height: 1.45;
    }}
    a {{ color: inherit; text-decoration: none; }}
    .page {{ page-break-after: always; }}
    .page:last-child {{ page-break-after: auto; }}
    .hero {{
      background: #121826;
      color: white;
      border-radius: 8px;
      padding: 24px 26px;
      position: relative;
      overflow: hidden;
      min-height: 210px;
    }}
    .hero:before {{
      content: "";
      position: absolute;
      inset: auto -80px -120px auto;
      width: 260px;
      height: 260px;
      border-radius: 50%;
      background: #2563eb;
      opacity: .18;
    }}
    .hero:after {{
      content: "";
      position: absolute;
      left: 0;
      bottom: 0;
      width: 100%;
      height: 6px;
      background: linear-gradient(90deg, #2f9e44, #0891b2, #d97706);
    }}
    .hero-main {{ display: grid; grid-template-columns: 104px 1fr; gap: 18px; position: relative; z-index: 1; }}
    .avatar {{ width: 104px; height: 104px; border-radius: 8px; border: 3px solid rgba(255,255,255,.18); object-fit: cover; }}
    .eyebrow {{ color: #a9b8d3; font-size: 9px; text-transform: uppercase; letter-spacing: .08em; font-weight: 700; }}
    h1 {{ margin: 4px 0 6px; font-size: 34px; line-height: 1.05; letter-spacing: 0; }}
    .subtitle {{ max-width: 560px; color: #dbeafe; font-size: 12px; }}
    .scope {{ margin-top: 14px; display: flex; gap: 8px; flex-wrap: wrap; }}
    .scope span {{ border: 1px solid rgba(255,255,255,.2); border-radius: 999px; padding: 4px 9px; color: #dbeafe; }}
    .metrics {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; margin-top: 12px; }}
    .metric {{ background: white; border: 1px solid {COLORS['line']}; border-radius: 8px; padding: 11px 12px; min-height: 74px; }}
    .metric-label {{ color: {COLORS['muted']}; font-size: 8.5px; text-transform: uppercase; font-weight: 700; letter-spacing: .07em; }}
    .metric-value {{ font-size: 24px; line-height: 1.08; font-weight: 800; margin-top: 4px; }}
    .metric-detail {{ color: {COLORS['muted']}; font-size: 9px; margin-top: 4px; }}
    .metric-green {{ border-top: 4px solid {COLORS['green']}; }}
    .metric-blue {{ border-top: 4px solid {COLORS['blue']}; }}
    .metric-teal {{ border-top: 4px solid {COLORS['teal']}; }}
    .metric-amber {{ border-top: 4px solid {COLORS['amber']}; }}
    .metric-violet {{ border-top: 4px solid {COLORS['violet']}; }}
    .panel-stat {{ border-left: 4px solid {COLORS['blue']}; padding: 7px 0 9px 12px; margin: 5px 0 14px; }}
    .panel-stat-green {{ border-left-color: {COLORS['green']}; }}
    .panel-stat-blue {{ border-left-color: {COLORS['blue']}; }}
    .panel-stat-teal {{ border-left-color: {COLORS['teal']}; }}
    .panel-stat-amber {{ border-left-color: {COLORS['amber']}; }}
    .panel-stat-value {{ font-size: 29px; line-height: 1.03; font-weight: 900; margin-top: 3px; }}
    .grid-2 {{ display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; }}
    .grid-3 {{ display: grid; grid-template-columns: 1.1fr .9fr .9fr; gap: 12px; margin-top: 12px; }}
    .panel {{ background: white; border: 1px solid {COLORS['line']}; border-radius: 8px; padding: 14px; }}
    .panel, .project, tr {{ break-inside: avoid; }}
    h2 {{ margin: 0 0 10px; font-size: 15px; line-height: 1.2; }}
    h3 {{ margin: 0 0 8px; font-size: 12px; }}
    .note {{ color: {COLORS['muted']}; font-size: 9px; }}
    .bar-row, .mix-row {{ display: grid; grid-template-columns: 42px 1fr 48px; gap: 8px; align-items: center; margin: 7px 0; }}
    .mix-row {{ grid-template-columns: 92px 1fr 48px; }}
    .bar-label, .mix-label {{ color: {COLORS['muted']}; font-weight: 700; }}
    .bar-track, .mix-track {{ height: 10px; background: #e8eef7; border-radius: 999px; overflow: hidden; }}
    .bar-fill {{ height: 100%; background: linear-gradient(90deg, {COLORS['green']}, {COLORS['teal']}); border-radius: 999px; }}
    .mix-fill {{ height: 100%; border-radius: 999px; }}
    .bar-value, .mix-value, .num {{ text-align: right; font-variant-numeric: tabular-nums; }}
    .strong {{ font-weight: 800; }}
    .month-bars {{ display: flex; gap: 4px; align-items: end; height: 104px; border-bottom: 1px solid {COLORS['line']}; padding-top: 10px; }}
    .month-bar {{ flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; }}
    .month-bar-fill {{ width: 100%; max-width: 13px; background: {COLORS['blue']}; border-radius: 4px 4px 0 0; }}
    .month-bar-label {{ color: {COLORS['muted']}; font-size: 7px; }}
    .lang-wrap {{ display: grid; grid-template-columns: 170px 1fr; align-items: center; gap: 6px; }}
    .donut-main {{ font-size: 22px; font-weight: 800; fill: {COLORS['ink']}; }}
    .donut-sub {{ font-size: 8px; fill: {COLORS['muted']}; }}
    .legend-row {{ display: grid; grid-template-columns: 12px 1fr 34px; gap: 8px; align-items: center; margin: 5px 0; }}
    .swatch {{ width: 10px; height: 10px; border-radius: 3px; display: inline-block; }}
    .legend-name {{ overflow-wrap: anywhere; }}
    .legend-pct {{ text-align: right; color: {COLORS['muted']}; }}
    table {{ width: 100%; border-collapse: collapse; }}
    th {{ text-align: left; color: {COLORS['muted']}; font-size: 8px; text-transform: uppercase; letter-spacing: .06em; border-bottom: 1px solid {COLORS['line']}; padding: 6px 5px; }}
    td {{ border-bottom: 1px solid #edf2f7; padding: 7px 5px; vertical-align: top; }}
    tr:last-child td {{ border-bottom: 0; }}
    .repo-name {{ font-weight: 800; overflow-wrap: anywhere; }}
    .repo-desc {{ color: {COLORS['muted']}; font-size: 8.5px; margin-top: 2px; }}
    .pill-wrap {{ display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }}
    .pill {{ border-radius: 999px; background: #e8f5ee; color: #176033; padding: 4px 8px; font-weight: 700; }}
    .muted-pill {{ background: #eef4ff; color: #1e40af; }}
    .project-grid {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }}
    .project {{ border: 1px solid {COLORS['line']}; border-radius: 8px; padding: 10px; background: #fbfdff; min-height: 78px; }}
    .project-title {{ font-weight: 900; font-size: 12px; }}
    .project-meta {{ color: {COLORS['muted']}; margin-top: 4px; }}
    .project-desc {{ margin-top: 7px; }}
    .year-heat {{ display: grid; grid-template-columns: 34px 1fr; gap: 7px; align-items: start; margin-bottom: 8px; }}
    .year-heat-label {{ color: {COLORS['muted']}; font-weight: 800; }}
    .heat-svg {{ width: 100%; height: 45px; display: block; }}
    .footer-note {{ color: {COLORS['muted']}; font-size: 8px; margin-top: 10px; }}
    .empty {{ color: {COLORS['muted']}; font-style: italic; }}
    .section-title {{ display: flex; justify-content: space-between; gap: 16px; align-items: end; }}
    .source-list {{ color: {COLORS['muted']}; font-size: 8px; overflow-wrap: anywhere; }}
    """

    html = f"""
    <!doctype html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>{LOGIN} GitHub Overview</title>
      <style>{css}</style>
    </head>
    <body>
      <section class="page">
        <div class="hero">
          <div class="hero-main">
            <img class="avatar" src="assets/avatar.png" alt="{LOGIN} avatar">
            <div>
              <div class="eyebrow">GitHub developer overview</div>
              <h1>{safe_text(profile.get('name') or LOGIN)}</h1>
              <div class="subtitle">
                Public profile and all available contribution years for
                <strong>@{LOGIN}</strong>. {safe_text(professional_summary)}
              </div>
              <div class="scope">
                <span>Scope: all years, not just 2026</span>
                <span>Generated {safe_text(human_date(AS_OF))}</span>
                <span>Profile: {safe_text(public_repo_url)}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="metrics">
          {metric_card("Profile-visible contributions", compact_int(summary['totals']['calendar']), f"{len(summary['yearly'])} contribution years", "green")}
          {metric_card("Public commits authored", compact_int(summary['search_totals']['public_commits_authored']), "GitHub public commit search", "blue")}
          {metric_card("Public pull requests", compact_int(summary['search_totals']['public_prs_authored']), f"{summary['search_totals']['public_issues_authored']} public issues", "teal")}
          {metric_card("Public repositories", str(len(repos)), source_detail, "amber")}
        </div>

        <div class="grid-3">
          <div class="panel">
            <h2>Activity Snapshot</h2>
            {yearly_bars(summary['yearly'])}
            <div class="footer-note">Contribution totals are GitHub profile-visible aggregates returned by GraphQL for each calendar year.</div>
          </div>
          <div class="panel">
            <h2>Repository Cadence</h2>
            {panel_stat("Last public push", last_push, active_repo_detail, "blue")}
            {panel_stat("Active days", compact_int(summary['active_days']), f"Longest streak: {summary['longest_streak']} days", "green")}
          </div>
          <div class="panel">
            <h2>Profile Signals</h2>
            <p><strong>Joined:</strong> {safe_text(account_created)} ({age_years:.1f} years ago)</p>
            <p><strong>Followers:</strong> {profile.get('followers', 0)} &nbsp; <strong>Following:</strong> {profile.get('following', 0)}</p>
            <p><strong>Public gists:</strong> {len(summary['gists'])}</p>
            <p><strong>Public orgs:</strong> {safe_text(org_names)}</p>
            <p><strong>Twitter:</strong> {safe_text(profile.get('twitter_username') or 'n/a')}</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="panel">
            <div class="section-title">
              <h2>Contribution Mix</h2>
              <span class="note">All available years</span>
            </div>
            {contribution_mix(summary)}
          </div>
          <div class="panel">
            <div class="section-title">
              <h2>Recent Cadence</h2>
              <span class="note">Last 24 months</span>
            </div>
            {recent_month_bars(summary['monthly_counts'])}
            <div class="footer-note">Best month: {safe_text(month_label(summary['best_month']['month']))} with {summary['best_month']['count']} contributions. Best day: {safe_text((summary['best_day'] or {}).get('date', 'n/a'))}.</div>
          </div>
        </div>
      </section>

      <section class="page">
        <div class="grid-2">
          <div class="panel">
            <h2>Source Repository Languages</h2>
            <div class="lang-wrap">
              {donut_svg(summary['language_bytes_sources'])}
              <div>{language_legend(summary['language_bytes_sources'])}</div>
            </div>
            <div class="footer-note">Language bytes are counted from public, non-fork repositories to avoid forked-code inflation.</div>
          </div>
          <div class="panel">
            <h2>Recent Public Events</h2>
            <p class="note">GitHub public events are a rolling recent window, not an all-time feed.</p>
            {event_summary(summary)}
            <p><strong>Recent pushed commits in event feed:</strong> {summary['recent_push_commits']}</p>
          </div>
        </div>

        <div class="panel" style="margin-top: 12px;">
          <div class="section-title">
            <h2>Contribution Destinations</h2>
            <span class="note">Top public repositories by visible contributions</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Repository</th><th class="num">Commits</th><th class="num">PRs</th><th class="num">Issues</th><th class="num">Reviews</th><th class="num">Total</th>
              </tr>
            </thead>
            <tbody>{contribution_repo_table(summary['repo_contributions'])}</tbody>
          </table>
          <div class="footer-note">Private repository names are omitted. Hidden/private contribution rows observed: {summary['hidden_repo_contribs']}.</div>
        </div>

      </section>

      <section class="page">
        <div class="panel">
          <div class="section-title">
            <h2>Public Repository Inventory</h2>
            <span class="note">Sorted by most recent push</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Repository</th><th>Type</th><th>Language</th><th class="num">Stars</th><th class="num">Forks</th><th>Last Push</th>
              </tr>
            </thead>
            <tbody>{repo_table(recent_repos, 12)}</tbody>
          </table>
        </div>

        <div class="grid-2">
          <div class="panel">
            <h2>Recent Public PRs</h2>
            <table>
              <thead><tr><th>Pull Request</th><th>State</th><th>Updated</th></tr></thead>
              <tbody>{recent_pr_rows(summary['recent_prs'], 4)}</tbody>
            </table>
          </div>
          <div class="panel">
            <h2>Repo Creation / Push Years</h2>
            {year_counter_rows("Created", summary['created_by_year'])}
            {year_counter_rows("Last pushed", summary['pushed_by_year'])}
          </div>
        </div>
      </section>

      <section class="page">
        <div class="panel">
          <div class="section-title">
            <h2>All-Year Contribution Heatmap</h2>
            <span class="note">2018 through 2026 YTD</span>
          </div>
          {render_heatmap(summary['days'])}
          <div class="footer-note">
            Source data: GitHub REST API, GitHub Search API, and GitHub GraphQL contribution collections. Search totals can be approximate and contribution visibility follows GitHub account/profile settings.
          </div>
          <div class="source-list">
            {'<br>'.join(safe_text(source) for source in data['sources'])}
          </div>
        </div>
      </section>
    </body>
    </html>
    """
    return html


def year_counter_rows(label: str, counter: Counter) -> str:
    if not counter:
        return "<div class=\"empty\">No data.</div>"
    max_count = max(counter.values())
    rows = [f"<h3>{safe_text(label)}</h3>"]
    for year, count in sorted(counter.items()):
        width = max(4, count / max_count * 100)
        rows.append(
            f"""
            <div class="bar-row">
              <div class="bar-label">{year}</div>
              <div class="bar-track"><div class="bar-fill" style="width:{width:.1f}%"></div></div>
              <div class="bar-value">{count}</div>
            </div>
            """
        )
    return "\n".join(rows)


def main() -> int:
    ASSETS.mkdir(parents=True, exist_ok=True)
    data = fetch_data()
    DATA_PATH.write_text(json.dumps(data, indent=2, sort_keys=True), encoding="utf-8")
    html = render_html(data)
    HTML_PATH.write_text(html, encoding="utf-8")
    HTML(filename=str(HTML_PATH), base_url=str(ROOT)).write_pdf(str(PDF_PATH))
    print(f"Wrote {DATA_PATH}")
    print(f"Wrote {HTML_PATH}")
    print(f"Wrote {PDF_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
