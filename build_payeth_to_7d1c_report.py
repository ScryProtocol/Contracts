#!/usr/bin/env python3
"""Build a styled PDF report for native ETH transfers between two addresses."""

from __future__ import annotations

import csv
import html
from collections import defaultdict
from datetime import UTC, datetime
from decimal import Decimal, ROUND_DOWN
from pathlib import Path

import requests
from weasyprint import HTML


ROOT = Path(__file__).parent
SOURCE = "0x9D31e30003f253563Ff108BC60B16Fdf2c93abb5"
DESTINATION = "0x7D1C0B09aC3adDd7577e01e98F1599569245aED1"
BASE_NAME = "payeth_to_7d1c_transactions"
HTML_PATH = ROOT / f"{BASE_NAME}.html"
PDF_PATH = ROOT / f"{BASE_NAME}.pdf"
CSV_PATH = ROOT / f"{BASE_NAME}.csv"
BLOCKSCOUT_API = "https://eth.blockscout.com/api"
BLOCKSCOUT_TX = "https://eth.blockscout.com/tx/"
BLOCKSCOUT_ADDRESS = "https://eth.blockscout.com/address/"


CSS = """
@page cover {
    size: A4;
    margin: 0;
}

@page body {
    size: A4;
    margin: 15mm 12mm 15mm 12mm;

    @top-left {
        content: "ETH Transfer Report";
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #667085;
    }

    @top-right {
        content: "pay.eth -> 0x7D1C...aED1";
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #667085;
    }

    @bottom-center {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #98a2b3;
    }
}

* {
    box-sizing: border-box;
}

html {
    color: #172033;
    font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
    font-size: 9pt;
    line-height: 1.42;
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
    padding: 22mm 21mm;
    color: #f8fbff;
    background:
        linear-gradient(135deg, #102437 0%, #173044 52%, #213241 100%);
    position: relative;
    overflow: hidden;
    page-break-after: always;
}

.cover::before {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 5mm;
    background: linear-gradient(90deg, #21a67a 0 34%, #e4b94f 34% 68%, #6ab1d1 68% 100%);
}

.cover::after {
    content: "";
    position: absolute;
    right: -48mm;
    top: 31mm;
    width: 128mm;
    height: 128mm;
    border: 1.2pt solid rgba(255, 255, 255, 0.14);
    transform: rotate(22deg);
}

.cover-inner {
    position: relative;
    z-index: 1;
    min-height: 253mm;
    display: flex;
    flex-direction: column;
}

.eyebrow {
    margin-top: 18mm;
    color: #98e2c6;
    font-size: 8.5pt;
    font-weight: 750;
    letter-spacing: 2.4pt;
    text-transform: uppercase;
}

.cover h1 {
    width: 144mm;
    margin: 10mm 0 0;
    color: #ffffff;
    font-size: 34pt;
    font-weight: 760;
    line-height: 1.04;
}

.subtitle {
    width: 146mm;
    margin-top: 7mm;
    color: #d8e5ee;
    font-size: 12.5pt;
    line-height: 1.45;
}

.address-pair {
    margin-top: 12mm;
    padding: 5mm 5.5mm;
    border-left: 2.5pt solid #21a67a;
    background: rgba(255, 255, 255, 0.075);
    color: #eaf4f8;
    font-size: 8.8pt;
    line-height: 1.65;
}

.addr-label {
    display: inline-block;
    width: 18mm;
    color: #acc0cd;
    font-weight: 700;
}

.metric-grid {
    margin-top: auto;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 4mm;
}

.metric {
    border-top: 1pt solid rgba(255, 255, 255, 0.28);
    padding-top: 4mm;
}

.metric-value {
    display: block;
    color: #ffffff;
    font-size: 20pt;
    font-weight: 770;
    line-height: 1.1;
}

.metric-label {
    display: block;
    margin-top: 1.6mm;
    color: #c8d4de;
    font-size: 8.3pt;
    line-height: 1.35;
}

.cover-footer {
    margin-top: 12mm;
    padding-top: 5mm;
    border-top: 1pt solid rgba(255, 255, 255, 0.22);
    display: flex;
    justify-content: space-between;
    color: #b7c5d0;
    font-size: 8.6pt;
}

.content {
    page: body;
}

h2 {
    margin: 0 0 4.5mm;
    color: #172033;
    font-size: 16pt;
    line-height: 1.2;
}

h3 {
    margin: 7.5mm 0 3mm;
    color: #0f5d77;
    font-size: 11.3pt;
    line-height: 1.2;
    page-break-after: avoid;
}

p {
    margin: 0 0 3mm;
}

.note {
    margin: 0 0 5mm;
    padding: 3.5mm 4mm;
    border-left: 2pt solid #e4b94f;
    background: #fff8e1;
    color: #5c4813;
    font-size: 8.6pt;
}

.summary-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 3mm;
    margin: 3mm 0 6mm;
}

.summary-card {
    padding: 3.5mm;
    border: 0.6pt solid #d0d7de;
    border-radius: 3mm;
    background: #f8fafc;
}

.summary-card strong {
    display: block;
    margin-bottom: 1mm;
    color: #101828;
    font-size: 12pt;
    line-height: 1.15;
}

.summary-card span {
    color: #667085;
    font-size: 7.8pt;
    line-height: 1.25;
}

.address-table,
.month-table,
.tx-table {
    width: 100%;
    border-collapse: collapse;
}

.address-table th,
.address-table td,
.month-table th,
.month-table td,
.tx-table th,
.tx-table td {
    border-bottom: 0.5pt solid #dce3ea;
    padding: 2.2mm 2mm;
    vertical-align: top;
}

.address-table th,
.month-table th,
.tx-table th {
    color: #4a5568;
    background: #edf4f7;
    font-size: 7.2pt;
    letter-spacing: 0;
    text-align: left;
    text-transform: uppercase;
}

.address-table td {
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 7.5pt;
    word-break: break-all;
}

.month-table td {
    font-size: 8.4pt;
}

.tx-table {
    margin-top: 2mm;
    font-size: 7.45pt;
}

.tx-table tbody tr:nth-child(even) {
    background: #f8fafc;
}

.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.mono {
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 7.1pt;
}

.hash {
    color: #0f5d77;
    font-weight: 700;
}

.status {
    color: #117a55;
    font-weight: 700;
}

.break-before {
    page-break-before: always;
}

.small {
    color: #667085;
    font-size: 7.8pt;
}
"""


def wei_to_eth(value: str | int) -> Decimal:
    return Decimal(str(value)) / Decimal(10) ** 18


def format_eth(value: Decimal, places: int = 18) -> str:
    quant = Decimal(1).scaleb(-places)
    rounded = value.quantize(quant, rounding=ROUND_DOWN)
    text = format(rounded.normalize(), "f")
    return "0" if text == "-0" else text


def short_hash(value: str) -> str:
    return f"{value[:10]}...{value[-8:]}"


def utc_dt(timestamp: str) -> datetime:
    return datetime.fromtimestamp(int(timestamp), UTC)


def fetch_transactions() -> list[dict[str, str]]:
    params = {
        "module": "account",
        "action": "txlist",
        "address": SOURCE,
        "startblock": "0",
        "endblock": "99999999",
        "sort": "asc",
    }
    response = requests.get(BLOCKSCOUT_API, params=params, timeout=60)
    response.raise_for_status()
    payload = response.json()
    if payload.get("message") != "OK":
        raise RuntimeError(f"Blockscout returned {payload.get('message')}: {payload.get('result')}")

    source = SOURCE.lower()
    destination = DESTINATION.lower()
    matches = [
        tx
        for tx in payload["result"]
        if tx.get("from", "").lower() == source and tx.get("to", "").lower() == destination
    ]
    return matches


def write_csv(rows: list[dict[str, str]]) -> None:
    fields = [
        "utc_datetime",
        "block_number",
        "hash",
        "from",
        "to",
        "value_eth",
        "value_wei",
        "status",
        "gas_used",
        "gas_price_wei",
    ]
    with CSV_PATH.open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        for tx in rows:
            status = "success" if tx.get("txreceipt_status") == "1" else "failed"
            writer.writerow(
                {
                    "utc_datetime": utc_dt(tx["timeStamp"]).strftime("%Y-%m-%d %H:%M:%S UTC"),
                    "block_number": tx["blockNumber"],
                    "hash": tx["hash"],
                    "from": tx["from"],
                    "to": tx["to"],
                    "value_eth": format_eth(wei_to_eth(tx["value"])),
                    "value_wei": tx["value"],
                    "status": status,
                    "gas_used": tx.get("gasUsed", ""),
                    "gas_price_wei": tx.get("gasPrice", ""),
                }
            )


def month_summary(rows: list[dict[str, str]]) -> list[tuple[str, int, Decimal]]:
    buckets: dict[str, list[dict[str, str]]] = defaultdict(list)
    for tx in rows:
        buckets[utc_dt(tx["timeStamp"]).strftime("%Y-%m")].append(tx)
    summary = []
    for month, txs in sorted(buckets.items()):
        summary.append((month, len(txs), sum(wei_to_eth(tx["value"]) for tx in txs)))
    return summary


def build_html(rows: list[dict[str, str]]) -> str:
    generated = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    total_eth = sum(wei_to_eth(tx["value"]) for tx in rows)
    first_dt = utc_dt(rows[0]["timeStamp"]) if rows else None
    last_dt = utc_dt(rows[-1]["timeStamp"]) if rows else None
    successful = sum(1 for tx in rows if tx.get("txreceipt_status") == "1")
    failed = len(rows) - successful
    range_text = (
        f"{first_dt.strftime('%b %-d, %Y')} to {last_dt.strftime('%b %-d, %Y')}"
        if first_dt and last_dt
        else "No matching transfers"
    )

    month_rows = []
    for month, count, value in month_summary(rows):
        month_rows.append(
            "<tr>"
            f"<td>{html.escape(month)}</td>"
            f"<td class='num'>{count}</td>"
            f"<td class='num'>{html.escape(format_eth(value, 12))}</td>"
            "</tr>"
        )

    tx_rows = []
    for idx, tx in enumerate(rows, 1):
        tx_dt = utc_dt(tx["timeStamp"]).strftime("%Y-%m-%d %H:%M")
        status = "Success" if tx.get("txreceipt_status") == "1" else "Failed"
        tx_hash = tx["hash"]
        tx_rows.append(
            "<tr>"
            f"<td class='num'>{idx}</td>"
            f"<td>{html.escape(tx_dt)}</td>"
            f"<td class='num'>{html.escape(tx['blockNumber'])}</td>"
            f"<td class='mono hash'><a href='{BLOCKSCOUT_TX}{html.escape(tx_hash)}'>{html.escape(short_hash(tx_hash))}</a></td>"
            f"<td class='num'>{html.escape(format_eth(wei_to_eth(tx['value']), 18))}</td>"
            f"<td class='status'>{html.escape(status)}</td>"
            "</tr>"
        )

    return f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>ETH Transfer Report - pay.eth to 0x7D1C</title>
  <style>{CSS}</style>
</head>
<body>
  <section class="cover">
    <div class="cover-inner">
      <div class="eyebrow">Ethereum mainnet transfer extract</div>
      <h1>ETH Transfers From pay.eth</h1>
      <p class="subtitle">Native ETH transactions from {html.escape(SOURCE)} to {html.escape(DESTINATION)}, filtered from Blockscout account transaction data.</p>
      <div class="address-pair">
        <div><span class="addr-label">From</span>{html.escape(SOURCE)}</div>
        <div><span class="addr-label">To</span>{html.escape(DESTINATION)}</div>
      </div>
      <div class="metric-grid">
        <div class="metric">
          <span class="metric-value">{len(rows)}</span>
          <span class="metric-label">matching transactions</span>
        </div>
        <div class="metric">
          <span class="metric-value">{html.escape(format_eth(total_eth, 12))}</span>
          <span class="metric-label">total ETH value sent</span>
        </div>
        <div class="metric">
          <span class="metric-value">{successful}</span>
          <span class="metric-label">successful transactions</span>
        </div>
        <div class="metric">
          <span class="metric-value">{range_text}</span>
          <span class="metric-label">UTC date range</span>
        </div>
      </div>
      <div class="cover-footer">
        <span>Generated {generated}</span>
        <span>Source: eth.blockscout.com</span>
      </div>
    </div>
  </section>

  <main class="content">
    <h2>Summary</h2>
    <p class="note">Scope: normal Ethereum mainnet transactions where the transaction <strong>from</strong> address equals the source and the transaction <strong>to</strong> address equals the destination. Values are the native ETH value field. ERC-20 token transfers and internal traces are not included.</p>

    <div class="summary-grid">
      <div class="summary-card"><strong>{len(rows)}</strong><span>matching transactions</span></div>
      <div class="summary-card"><strong>{html.escape(format_eth(total_eth, 12))}</strong><span>total ETH sent</span></div>
      <div class="summary-card"><strong>{successful}</strong><span>successful</span></div>
      <div class="summary-card"><strong>{failed}</strong><span>failed</span></div>
    </div>

    <h3>Addresses</h3>
    <table class="address-table">
      <thead><tr><th>Role</th><th>Address</th></tr></thead>
      <tbody>
        <tr><th>Source</th><td><a href="{BLOCKSCOUT_ADDRESS}{html.escape(SOURCE)}">{html.escape(SOURCE)}</a></td></tr>
        <tr><th>Destination</th><td><a href="{BLOCKSCOUT_ADDRESS}{html.escape(DESTINATION)}">{html.escape(DESTINATION)}</a></td></tr>
      </tbody>
    </table>

    <h3>Monthly Totals</h3>
    <table class="month-table">
      <thead><tr><th>Month</th><th class="num">Transactions</th><th class="num">ETH value</th></tr></thead>
      <tbody>
        {''.join(month_rows)}
      </tbody>
    </table>

    <h2 class="break-before">Transactions</h2>
    <p class="small">All times are UTC. Hashes link to Blockscout transaction pages. The companion CSV contains full hashes and wei values.</p>
    <table class="tx-table">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>UTC date</th>
          <th class="num">Block</th>
          <th>Tx hash</th>
          <th class="num">Value ETH</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {''.join(tx_rows)}
      </tbody>
    </table>
  </main>
</body>
</html>
"""


def main() -> None:
    rows = fetch_transactions()
    write_csv(rows)
    HTML_PATH.write_text(build_html(rows), encoding="utf-8")
    HTML(filename=str(HTML_PATH)).write_pdf(str(PDF_PATH))
    print(f"wrote {PDF_PATH}")
    print(f"wrote {HTML_PATH}")
    print(f"wrote {CSV_PATH}")
    print(f"transactions: {len(rows)}")
    print(f"total ETH: {format_eth(sum(wei_to_eth(tx['value']) for tx in rows), 18)}")


if __name__ == "__main__":
    main()
