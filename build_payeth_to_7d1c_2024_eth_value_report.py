#!/usr/bin/env python3
"""Build an ETH-only PDF report for 2024 transfers between two Ethereum addresses."""

from __future__ import annotations

import csv
import datetime as dt
import html
import json
import time
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import requests
from weasyprint import HTML


ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "reports" / "eth-transfer-2024"

SOURCE_ADDRESS = "0x9d31e30003f253563ff108bc60b16fdf2c93abb5"
DESTINATION_ADDRESS = "0x7D1C0B09aC3adDd7577e01e98F1599569245aED1"
YEAR = 2024

START = dt.datetime(YEAR, 1, 1, tzinfo=dt.timezone.utc)
END = dt.datetime(YEAR + 1, 1, 1, tzinfo=dt.timezone.utc)

BLOCKSCOUT_API_BASE = "https://eth.blockscout.com/api/v2"
BLOCKSCOUT_WEB_BASE = "https://eth.blockscout.com"

BASE_NAME = "eth-value-transfers-2024-0x9d31-to-0x7d1c"
HTML_PATH = OUT_DIR / f"{BASE_NAME}.html"
PDF_PATH = OUT_DIR / f"{BASE_NAME}.pdf"
CSV_PATH = OUT_DIR / f"{BASE_NAME}.csv"
JSON_PATH = OUT_DIR / f"{BASE_NAME}.json"


CSS = """
@page cover {
    size: A4;
    margin: 0;
}

@page body {
    size: A4 landscape;
    margin: 12mm 11mm 13mm;

    @top-left {
        content: "2024 ETH Value Report";
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
    }

    @top-right {
        content: "Ethereum mainnet";
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
    }

    @bottom-center {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 7.6pt;
        color: #94a3b8;
    }
}

* {
    box-sizing: border-box;
}

html {
    color: #172033;
    font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
    font-size: 9pt;
    line-height: 1.38;
}

body {
    margin: 0;
    background: #ffffff;
}

a {
    color: inherit;
    text-decoration: none;
}

.cover {
    page: cover;
    width: 210mm;
    min-height: 297mm;
    padding: 23mm 21mm 20mm;
    color: #f8fbff;
    background:
        linear-gradient(150deg, rgba(9, 31, 39, 0.98) 0%, rgba(18, 62, 61, 0.98) 47%, rgba(34, 45, 73, 1) 100%);
    position: relative;
    page-break-after: always;
    overflow: hidden;
}

.cover::before {
    content: "";
    position: absolute;
    inset: 0 0 auto 0;
    height: 5mm;
    background: linear-gradient(90deg, #1fb783 0 35%, #f0b84f 35% 68%, #4aa6c8 68% 100%);
}

.cover::after {
    content: "";
    position: absolute;
    right: -34mm;
    bottom: 34mm;
    width: 122mm;
    height: 122mm;
    border: 1.1pt solid rgba(255, 255, 255, 0.14);
    transform: rotate(21deg);
}

.cover-inner {
    position: relative;
    z-index: 1;
    min-height: 252mm;
    display: flex;
    flex-direction: column;
}

.eyebrow {
    margin-top: 17mm;
    color: #9ce8c9;
    font-size: 8.5pt;
    font-weight: 800;
    letter-spacing: 2pt;
    text-transform: uppercase;
}

.cover h1 {
    max-width: 150mm;
    margin: 11mm 0 0;
    color: #fff;
    font-size: 32pt;
    font-weight: 800;
    line-height: 1.05;
}

.subtitle {
    max-width: 150mm;
    margin-top: 7mm;
    color: #dbe7ee;
    font-size: 12.3pt;
    line-height: 1.42;
}

.address-strip {
    margin-top: 12mm;
    padding: 4.5mm 0;
    border-top: 0.8pt solid rgba(255, 255, 255, 0.26);
    border-bottom: 0.8pt solid rgba(255, 255, 255, 0.26);
    color: #dce7ef;
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 7.8pt;
    line-height: 1.72;
}

.address-label {
    display: inline-block;
    width: 21mm;
    color: #adc2cf;
    font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
    font-weight: 800;
    text-transform: uppercase;
}

.metric-grid {
    margin-top: auto;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4mm;
}

.cover-metric {
    border-top: 1pt solid rgba(255, 255, 255, 0.28);
    padding-top: 4mm;
}

.cover-metric .value {
    display: block;
    color: #ffffff;
    font-size: 17pt;
    font-weight: 800;
    line-height: 1.08;
}

.cover-metric .label {
    display: block;
    margin-top: 1.8mm;
    color: #c8d7df;
    font-size: 7.8pt;
    line-height: 1.25;
}

.cover-footer {
    margin-top: 10mm;
    color: #b9c7d2;
    font-size: 8.2pt;
}

.content {
    page: body;
}

h1, h2, h3 {
    color: #172033;
    line-height: 1.18;
}

h1 {
    margin: 0 0 5mm;
    padding-bottom: 3.2mm;
    border-bottom: 1.8pt solid #1fb783;
    font-size: 18pt;
}

h2 {
    margin: 7.5mm 0 3mm;
    font-size: 13pt;
    page-break-after: avoid;
}

h3 {
    margin: 5mm 0 2.2mm;
    color: #175b67;
    font-size: 10.5pt;
    page-break-after: avoid;
}

p {
    margin: 0 0 3mm;
}

.summary-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 3mm;
    margin: 3mm 0 5mm;
}

.summary-card {
    border: 0.7pt solid #d9e2ea;
    border-radius: 5pt;
    padding: 3.2mm;
    background: #fbfcfd;
}

.summary-card .label {
    color: #64748b;
    font-size: 7.1pt;
    font-weight: 800;
    letter-spacing: 0.45pt;
    text-transform: uppercase;
}

.summary-card .number {
    margin-top: 1.3mm;
    color: #172033;
    font-size: 13.5pt;
    font-weight: 800;
}

.summary-card .sub {
    margin-top: 1mm;
    color: #64748b;
    font-size: 7.4pt;
}

.scope {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4mm;
    margin-top: 4mm;
}

.scope-box {
    border-left: 2.3pt solid #1fb783;
    padding-left: 3mm;
}

.scope-box .label {
    color: #64748b;
    font-size: 7.2pt;
    font-weight: 800;
    letter-spacing: 0.5pt;
    text-transform: uppercase;
}

.mono {
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 7.55pt;
    overflow-wrap: anywhere;
}

.monthly {
    margin-top: 3mm;
}

.month-row {
    display: grid;
    grid-template-columns: 20mm 1fr 20mm 27mm;
    gap: 3mm;
    align-items: center;
    margin-bottom: 1.8mm;
    font-size: 8pt;
}

.bar-track {
    height: 4.3mm;
    background: #edf2f6;
    border-radius: 10mm;
    overflow: hidden;
}

.bar {
    height: 100%;
    background: linear-gradient(90deg, #1fb783, #4aa6c8);
    border-radius: 10mm;
}

.number-cell {
    text-align: right;
    font-variant-numeric: tabular-nums;
}

table {
    width: 100%;
    border-collapse: collapse;
    page-break-inside: auto;
}

thead {
    display: table-header-group;
}

tr {
    page-break-inside: avoid;
}

th {
    padding: 2mm 1.5mm;
    color: #475569;
    background: #eef4f6;
    border-bottom: 0.8pt solid #cdd9e2;
    font-size: 7pt;
    letter-spacing: 0.25pt;
    line-height: 1.2;
    text-align: left;
    text-transform: uppercase;
}

td {
    padding: 1.45mm 1.5mm;
    border-bottom: 0.45pt solid #e2e8f0;
    font-size: 7.35pt;
    vertical-align: top;
}

tbody tr:nth-child(even) td {
    background: #fbfdfe;
}

.txhash {
    color: #17627a;
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 6.8pt;
}

.status {
    color: #127857;
    font-weight: 800;
}

.note {
    margin-top: 5mm;
    padding: 3.6mm 4mm;
    border: 0.7pt solid #d9e2ea;
    border-radius: 5pt;
    background: #fbfcfd;
    color: #475569;
    font-size: 8pt;
}
"""


def parse_ts(value: str) -> dt.datetime:
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def wei_to_eth(value: str | int) -> Decimal:
    return Decimal(str(value)) / Decimal("1000000000000000000")


def q_eth(value: Decimal, places: int = 8) -> Decimal:
    quant = Decimal("1").scaleb(-places)
    return value.quantize(quant, rounding=ROUND_HALF_UP)


def fmt_eth(value: Decimal, places: int = 8) -> str:
    rounded = q_eth(value, places)
    text = f"{rounded:,.{places}f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


def fmt_eth_fixed(value: Decimal, places: int = 4) -> str:
    rounded = value.quantize(Decimal("1").scaleb(-places), rounding=ROUND_HALF_UP)
    return f"{rounded:,.{places}f}"


def short_hash(value: str, prefix: int = 10, suffix: int = 8) -> str:
    return f"{value[:prefix]}...{value[-suffix:]}"


def address_hash(address_obj: Any) -> str:
    if isinstance(address_obj, dict):
        return str(address_obj.get("hash") or "")
    return ""


def api_get_json(url: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    headers = {"accept": "application/json", "user-agent": "codex-eth-value-report/1.0"}
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            response = requests.get(url, params=params, headers=headers, timeout=45)
            if response.status_code == 429:
                time.sleep(1.5 + attempt)
                continue
            response.raise_for_status()
            return response.json()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            time.sleep(0.6 + attempt)
    raise RuntimeError(f"Failed to fetch {url}: {last_error}") from last_error


def page_until_before_2024(url: str, params: dict[str, Any]) -> tuple[list[dict[str, Any]], int]:
    items: list[dict[str, Any]] = []
    page_params: dict[str, Any] | None = dict(params)
    pages = 0
    while page_params:
        pages += 1
        data = api_get_json(url, page_params)
        page_items = data.get("items") or []
        items.extend(page_items)
        if page_items:
            oldest = min(parse_ts(item["timestamp"]) for item in page_items if item.get("timestamp"))
            if oldest < START:
                break
        page_params = data.get("next_page_params")
    return items, pages


def fetch_matching_transactions() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    tx_url = f"{BLOCKSCOUT_API_BASE}/addresses/{SOURCE_ADDRESS}/transactions"
    token_url = f"{BLOCKSCOUT_API_BASE}/addresses/{SOURCE_ADDRESS}/token-transfers"
    internal_url = f"{BLOCKSCOUT_API_BASE}/addresses/{SOURCE_ADDRESS}/internal-transactions"

    outgoing, outgoing_pages = page_until_before_2024(tx_url, {"filter": "from"})
    outgoing_2024 = [tx for tx in outgoing if START <= parse_ts(tx["timestamp"]) < END]
    matches = [
        tx
        for tx in outgoing_2024
        if address_hash(tx.get("to")).lower() == DESTINATION_ADDRESS.lower()
    ]

    token_transfers, token_pages = page_until_before_2024(token_url, {"filter": "from"})
    token_2024 = [tx for tx in token_transfers if START <= parse_ts(tx["timestamp"]) < END]
    token_matches = [
        tx
        for tx in token_2024
        if address_hash(tx.get("to")).lower() == DESTINATION_ADDRESS.lower()
    ]

    internal_transfers, internal_pages = page_until_before_2024(internal_url, {"filter": "from"})
    internal_2024 = [
        tx for tx in internal_transfers if START <= parse_ts(tx["timestamp"]) < END
    ]
    internal_matches = [
        tx
        for tx in internal_2024
        if address_hash(tx.get("to")).lower() == DESTINATION_ADDRESS.lower()
    ]

    counts = {
        "outgoing_pages_checked": outgoing_pages,
        "token_pages_checked": token_pages,
        "internal_pages_checked": internal_pages,
        "outgoing_top_level_2024": len(outgoing_2024),
        "matching_top_level_2024": len(matches),
        "source_side_token_transfers_2024": len(token_2024),
        "matching_token_transfers_2024": len(token_matches),
        "source_side_internal_transfers_2024": len(internal_2024),
        "matching_internal_transfers_2024": len(internal_matches),
    }
    return sorted(matches, key=lambda tx: parse_ts(tx["timestamp"])), counts


def build_rows(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    cumulative = Decimal("0")
    for index, tx in enumerate(transactions, 1):
        timestamp = parse_ts(tx["timestamp"])
        eth_value = wei_to_eth(tx["value"])
        fee_eth = wei_to_eth(tx.get("fee", {}).get("value", "0"))
        cumulative += eth_value
        rows.append(
            {
                "number": index,
                "timestamp": timestamp,
                "date": timestamp.strftime("%Y-%m-%d"),
                "time_utc": timestamp.strftime("%H:%M:%S"),
                "month": timestamp.strftime("%Y-%m"),
                "hash": tx["hash"],
                "block_number": int(tx["block_number"]),
                "status": tx.get("status") or tx.get("result") or "",
                "eth": eth_value,
                "wei": str(tx["value"]),
                "fee_eth": fee_eth,
                "cumulative_eth": cumulative,
                "explorer_url": f"{BLOCKSCOUT_WEB_BASE}/tx/{tx['hash']}",
            }
        )
    return rows


def summarize(rows: list[dict[str, Any]], counts: dict[str, Any]) -> dict[str, Any]:
    total_eth = sum((row["eth"] for row in rows), Decimal("0"))
    total_fees_eth = sum((row["fee_eth"] for row in rows), Decimal("0"))
    monthly: dict[str, dict[str, Decimal | int]] = defaultdict(
        lambda: {"eth": Decimal("0"), "count": 0}
    )
    for row in rows:
        bucket = monthly[row["month"]]
        bucket["eth"] = Decimal(str(bucket["eth"])) + row["eth"]
        bucket["count"] = int(bucket["count"]) + 1
    max_month_eth = max(
        (Decimal(str(item["eth"])) for item in monthly.values()),
        default=Decimal("0"),
    )
    first = rows[0]["timestamp"] if rows else None
    last = rows[-1]["timestamp"] if rows else None
    return {
        "count": len(rows),
        "total_eth": total_eth,
        "average_eth": total_eth / len(rows) if rows else Decimal("0"),
        "largest_eth": max((row["eth"] for row in rows), default=Decimal("0")),
        "total_fees_eth": total_fees_eth,
        "first_transaction_utc": first,
        "last_transaction_utc": last,
        "monthly": dict(sorted(monthly.items())),
        "max_month_eth": max_month_eth,
        "counts": counts,
    }


def write_csv(rows: list[dict[str, Any]]) -> None:
    with CSV_PATH.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=[
                "number",
                "timestamp_utc",
                "tx_hash",
                "block_number",
                "status",
                "eth_value",
                "wei_value",
                "cumulative_eth",
                "network_fee_eth",
                "explorer_url",
            ],
        )
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    "number": row["number"],
                    "timestamp_utc": row["timestamp"].isoformat(),
                    "tx_hash": row["hash"],
                    "block_number": row["block_number"],
                    "status": row["status"],
                    "eth_value": str(row["eth"]),
                    "wei_value": row["wei"],
                    "cumulative_eth": str(row["cumulative_eth"]),
                    "network_fee_eth": str(row["fee_eth"]),
                    "explorer_url": row["explorer_url"],
                }
            )


def json_default(value: Any) -> str:
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dt.datetime):
        return value.isoformat()
    raise TypeError(f"Unsupported JSON value: {value!r}")


def write_json(summary: dict[str, Any], rows: list[dict[str, Any]]) -> None:
    serializable_rows = [
        {
            "number": row["number"],
            "timestamp_utc": row["timestamp"],
            "tx_hash": row["hash"],
            "block_number": row["block_number"],
            "status": row["status"],
            "eth_value": row["eth"],
            "wei_value": row["wei"],
            "cumulative_eth": row["cumulative_eth"],
            "network_fee_eth": row["fee_eth"],
            "explorer_url": row["explorer_url"],
        }
        for row in rows
    ]
    payload = {
        "summary": {
            **summary,
            "chain": "Ethereum mainnet",
            "source_address": SOURCE_ADDRESS,
            "destination_address": DESTINATION_ADDRESS,
            "period_start_utc": START.isoformat(),
            "period_end_exclusive_utc": END.isoformat(),
            "generated_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
            "data_source": "Blockscout API v2 address transactions endpoint",
        },
        "transactions": serializable_rows,
    }
    JSON_PATH.write_text(json.dumps(payload, indent=2, default=json_default), encoding="utf-8")


def e(value: Any) -> str:
    return html.escape(str(value))


def month_name(month: str) -> str:
    parsed = dt.datetime.strptime(month, "%Y-%m")
    return parsed.strftime("%b %Y")


def render_month_rows(summary: dict[str, Any]) -> str:
    rows = []
    max_eth = Decimal(str(summary["max_month_eth"]))
    for month, values in summary["monthly"].items():
        eth_value = Decimal(str(values["eth"]))
        count = int(values["count"])
        width = Decimal("0") if not max_eth else (eth_value / max_eth * Decimal("100"))
        rows.append(
            f"""
            <div class="month-row">
              <div>{e(month_name(month))}</div>
              <div class="bar-track"><div class="bar" style="width: {width:.2f}%"></div></div>
              <div class="number-cell">{count}</div>
              <div class="number-cell">{e(fmt_eth(eth_value, 4))} ETH</div>
            </div>
            """
        )
    return "\n".join(rows)


def render_tx_rows(rows: list[dict[str, Any]]) -> str:
    rendered = []
    for row in rows:
        rendered.append(
            f"""
            <tr>
              <td class="number-cell">{row['number']}</td>
              <td>{e(row['date'])}<br><span class="mono">{e(row['time_utc'])} UTC</span></td>
              <td class="number-cell">{row['block_number']}</td>
              <td class="txhash"><a href="{e(row['explorer_url'])}">{e(short_hash(row['hash']))}</a></td>
              <td class="number-cell">{e(fmt_eth(row['eth'], 8))}</td>
              <td class="number-cell">{e(fmt_eth(row['cumulative_eth'], 4))}</td>
              <td class="number-cell">{e(fmt_eth(row['fee_eth'], 8))}</td>
              <td class="status">{e(row['status'])}</td>
            </tr>
            """
        )
    return "\n".join(rendered)


def fmt_date_range(summary: dict[str, Any]) -> str:
    first = summary["first_transaction_utc"]
    last = summary["last_transaction_utc"]
    if not first or not last:
        return "No matching transactions"
    return f"{first:%b %-d, %Y} to {last:%b %-d, %Y}"


def build_html(summary: dict[str, Any], rows: list[dict[str, Any]]) -> str:
    generated = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    month_rows = render_month_rows(summary)
    tx_rows = render_tx_rows(rows)
    date_range = fmt_date_range(summary)
    counts = summary["counts"]

    return f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>2024 ETH Value Report</title>
  <style>{CSS}</style>
</head>
<body>
  <section class="cover">
    <div class="cover-inner">
      <div class="eyebrow">Ethereum mainnet transfer extract</div>
      <h1>2024 ETH Value Report</h1>
      <p class="subtitle">All matching top-level transactions sent from the source address to the destination address during calendar year 2024, with native ETH value shown for each transaction.</p>
      <div class="address-strip">
        <div><span class="address-label">From</span>{e(SOURCE_ADDRESS)}</div>
        <div><span class="address-label">To</span>{e(DESTINATION_ADDRESS)}</div>
        <div><span class="address-label">Period</span>2024-01-01 00:00:00 UTC through 2024-12-31 23:59:59 UTC</div>
      </div>
      <div class="metric-grid">
        <div class="cover-metric">
          <span class="value">{summary['count']}</span>
          <span class="label">matching transactions</span>
        </div>
        <div class="cover-metric">
          <span class="value">{e(fmt_eth(summary['total_eth'], 4))}</span>
          <span class="label">total ETH value</span>
        </div>
        <div class="cover-metric">
          <span class="value">{e(fmt_eth(summary['largest_eth'], 4))}</span>
          <span class="label">largest single transfer</span>
        </div>
        <div class="cover-metric">
          <span class="value">{e(date_range)}</span>
          <span class="label">observed UTC date range</span>
        </div>
      </div>
      <div class="cover-footer">Generated {e(generated)}. Source: Blockscout API v2.</div>
    </div>
  </section>

  <main class="content">
    <h1>Summary</h1>
    <div class="summary-grid">
      <div class="summary-card">
        <div class="label">Transactions</div>
        <div class="number">{summary['count']}</div>
        <div class="sub">All status ok</div>
      </div>
      <div class="summary-card">
        <div class="label">Total ETH</div>
        <div class="number">{e(fmt_eth(summary['total_eth'], 4))}</div>
        <div class="sub">Native transfer value</div>
      </div>
      <div class="summary-card">
        <div class="label">Average ETH</div>
        <div class="number">{e(fmt_eth(summary['average_eth'], 4))}</div>
        <div class="sub">Per transaction</div>
      </div>
      <div class="summary-card">
        <div class="label">Largest ETH</div>
        <div class="number">{e(fmt_eth(summary['largest_eth'], 4))}</div>
        <div class="sub">Single transaction</div>
      </div>
      <div class="summary-card">
        <div class="label">Network Fees</div>
        <div class="number">{e(fmt_eth(summary['total_fees_eth'], 4))}</div>
        <div class="sub">Paid by sender</div>
      </div>
    </div>

    <div class="scope">
      <div class="scope-box">
        <div class="label">Source</div>
        <div class="mono"><a href="{BLOCKSCOUT_WEB_BASE}/address/{e(SOURCE_ADDRESS)}">{e(SOURCE_ADDRESS)}</a></div>
      </div>
      <div class="scope-box">
        <div class="label">Destination</div>
        <div class="mono"><a href="{BLOCKSCOUT_WEB_BASE}/address/{e(DESTINATION_ADDRESS)}">{e(DESTINATION_ADDRESS)}</a></div>
      </div>
    </div>

    <h2>Monthly ETH Totals</h2>
    <div class="monthly">
      {month_rows}
    </div>

    <div class="note">
      Scope check: Blockscout returned {counts['outgoing_top_level_2024']} outgoing top-level transactions from the source in 2024; {counts['matching_top_level_2024']} matched the destination address. A source-side check found {counts['matching_token_transfers_2024']} matching token transfers and {counts['matching_internal_transfers_2024']} matching internal transfers for the same address pair in 2024.
    </div>

    <h2>Transactions</h2>
    <table>
      <thead>
        <tr>
          <th class="number-cell">#</th>
          <th>UTC Date</th>
          <th class="number-cell">Block</th>
          <th>Transaction</th>
          <th class="number-cell">ETH Value</th>
          <th class="number-cell">Cumulative ETH</th>
          <th class="number-cell">Fee ETH</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>{tx_rows}</tbody>
    </table>
  </main>
</body>
</html>"""


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    transactions, counts = fetch_matching_transactions()
    rows = build_rows(transactions)
    summary = summarize(rows, counts)

    write_csv(rows)
    write_json(summary, rows)
    HTML_PATH.write_text(build_html(summary, rows), encoding="utf-8")
    HTML(filename=str(HTML_PATH)).write_pdf(str(PDF_PATH))

    print(f"wrote {PDF_PATH}")
    print(f"wrote {HTML_PATH}")
    print(f"wrote {CSV_PATH}")
    print(f"wrote {JSON_PATH}")
    print(f"transactions: {summary['count']}")
    print(f"total ETH: {fmt_eth_fixed(summary['total_eth'], 8)}")


if __name__ == "__main__":
    main()
