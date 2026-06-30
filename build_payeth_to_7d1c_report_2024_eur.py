#!/usr/bin/env python3
"""Build a styled PDF report for 2024 native ETH transfers between two addresses with EUR values."""

from __future__ import annotations

import csv
import html
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal, ROUND_DOWN
from pathlib import Path
import time

import requests
from weasyprint import HTML


ROOT = Path(__file__).parent
SOURCE = "0x9D31e30003f253563Ff108BC60B16Fdf2c93abb5"
DESTINATION = "0x7D1C0B09aC3adDd7577e01e98F1599569245aED1"
YEAR = 2024
BASE_NAME = f"payeth_to_7d1c_transactions_{YEAR}_eur"
HTML_PATH = ROOT / f"{BASE_NAME}.html"
PDF_PATH = ROOT / f"{BASE_NAME}.pdf"
CSV_PATH = ROOT / f"{BASE_NAME}.csv"
BLOCKSCOUT_API = "https://eth.blockscout.com/api/v2/addresses"
COINGECKO_API = "https://api.coingecko.com/api/v3/coins/ethereum/history"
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

* { box-sizing: border-box; }
html { color: #172033; font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif; font-size: 9pt; line-height: 1.42; }
body { margin: 0; background: #ffffff; }
a { color: inherit; text-decoration: none; }
.cover { page: cover; width: 210mm; min-height: 297mm; padding: 22mm 21mm; color: #f8fbff; background: linear-gradient(135deg, #102437 0%, #173044 52%, #213241 100%); position: relative; overflow: hidden; page-break-after: always; }
.cover::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 5mm; background: linear-gradient(90deg, #21a67a 0 34%, #e4b94f 34% 68%, #6ab1d1 68% 100%); }
.cover::after { content: ""; position: absolute; right: -48mm; top: 31mm; width: 128mm; height: 128mm; border: 1.2pt solid rgba(255, 255, 255, 0.14); transform: rotate(22deg); }
.cover-inner { position: relative; z-index: 1; min-height: 253mm; display: flex; flex-direction: column; }
.eyebrow { margin-top: 18mm; color: #98e2c6; font-size: 8.5pt; font-weight: 750; letter-spacing: 2.4pt; text-transform: uppercase; }
.cover h1 { width: 144mm; margin: 10mm 0 0; color: #ffffff; font-size: 34pt; font-weight: 760; line-height: 1.04; }
.subtitle { width: 146mm; margin-top: 7mm; color: #d8e5ee; font-size: 12.5pt; line-height: 1.45; }
.address-pair { margin-top: 12mm; padding: 5mm 5.5mm; border-left: 2.5pt solid #21a67a; background: rgba(255, 255, 255, 0.075); color: #eaf4f8; font-size: 8.8pt; line-height: 1.65; }
.addr-label { display: inline-block; width: 18mm; color: #acc0cd; font-weight: 700; }
.metric-grid { margin-top: auto; display: grid; grid-template-columns: repeat(2, 1fr); gap: 4mm; }
.metric { border-top: 1pt solid rgba(255, 255, 255, 0.28); padding-top: 4mm; }
.metric-value { display: block; color: #ffffff; font-size: 20pt; font-weight: 770; line-height: 1.1; }
.metric-label { display: block; margin-top: 1.6mm; color: #c8d4de; font-size: 8.3pt; line-height: 1.35; }
.cover-footer { margin-top: 12mm; padding-top: 5mm; border-top: 1pt solid rgba(255, 255, 255, 0.22); display: flex; justify-content: space-between; color: #b7c5d0; font-size: 8.6pt; }
.content { page: body; }
h2 { margin: 0 0 4.5mm; color: #172033; font-size: 16pt; line-height: 1.2; }
h3 { margin: 7.5mm 0 3mm; color: #0f5d77; font-size: 11.3pt; line-height: 1.2; page-break-after: avoid; }
p { margin: 0 0 3mm; }
.note { margin: 0 0 5mm; padding: 3.5mm 4mm; border-left: 2pt solid #e4b94f; background: #fff8e1; color: #5c4813; font-size: 8.6pt; }
.summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin: 3mm 0 6mm; }
.summary-card { padding: 3.5mm; border: 0.6pt solid #d0d7de; border-radius: 3mm; background: #f8fafc; }
.summary-card strong { display: block; margin-bottom: 1mm; color: #101828; font-size: 12pt; line-height: 1.15; }
.summary-card span { color: #667085; font-size: 7.8pt; line-height: 1.25; }
.address-table, .month-table, .tx-table { width: 100%; border-collapse: collapse; }
.address-table th, .address-table td, .month-table th, .month-table td, .tx-table th, .tx-table td { border-bottom: 0.5pt solid #dce3ea; padding: 2.2mm 2mm; vertical-align: top; }
.address-table th, .month-table th, .tx-table th { color: #4a5568; background: #edf4f7; font-size: 7.2pt; letter-spacing: 0; text-align: left; text-transform: uppercase; }
.address-table td { font-family: "DejaVu Sans Mono", "Liberation Mono", monospace; font-size: 7.5pt; word-break: break-all; }
.month-table td { font-size: 8.4pt; }
.tx-table { margin-top: 2mm; font-size: 7.45pt; }
.tx-table tbody tr:nth-child(even) { background: #f8fafc; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.mono { font-family: "DejaVu Sans Mono", "Liberation Mono", monospace; font-size: 7.1pt; }
.hash { color: #0f5d77; font-weight: 700; }
.status { color: #117a55; font-weight: 700; }
.break-before { page-break-before: always; }
.small { color: #667085; font-size: 7.8pt; }
"""


def wei_to_eth(value: str | int) -> Decimal:
    return Decimal(str(value)) / Decimal(10) ** 18


def format_decimal(value: Decimal, places: int = 18) -> str:
    quant = Decimal(1).scaleb(-places)
    rounded = value.quantize(quant, rounding=ROUND_DOWN)
    text = format(rounded.normalize(), "f")
    return "0" if text == "-0" else text


def short_hash(value: str) -> str:
    return f"{value[:10]}...{value[-8:]}"


def parse_timestamp(timestamp: str) -> datetime:
    return datetime.fromisoformat(timestamp.replace("Z", "+00:00")).astimezone(timezone.utc)


def fetch_blockscout_transactions() -> list[dict[str, str]]:
    url = f"{BLOCKSCOUT_API}/{SOURCE}/transactions"
    params = {"filter": "from"}
    rows: list[dict[str, str]] = []

    while True:
        response = requests.get(url, params=params, timeout=60)
        response.raise_for_status()
        payload = response.json()
        items = payload.get("items", [])
        for item in items:
            to_field = item.get("to") or {}
            if to_field.get("hash", "").lower() != DESTINATION.lower():
                continue
            tx_ts = parse_timestamp(item["timestamp"])
            if tx_ts.year != YEAR:
                continue
            rows.append(item)

        next_page = payload.get("next_page_params")
        if not next_page:
            break
        params = next_page
        time.sleep(0.5)

    return rows


def fetch_eur_rate(date_str: str, cache: dict[str, Decimal]) -> Decimal:
    if date_str in cache:
        return cache[date_str]
    params = {"date": date_str, "localization": "false"}
    response = requests.get(COINGECKO_API, params=params, timeout=30)
    response.raise_for_status()
    payload = response.json()
    eur = payload.get("market_data", {}).get("current_price", {}).get("eur")
    if eur is None:
        raise RuntimeError(f"Missing EUR price for {date_str}")
    rate = Decimal(str(eur))
    cache[date_str] = rate
    time.sleep(1.2)
    return rate


def build_rows(items: list[dict[str, str]]) -> list[dict[str, str]]:
    rates: dict[str, Decimal] = {}
    rows: list[dict[str, str]] = []

    for item in items:
        ts = parse_timestamp(item["timestamp"])
        date_str = ts.strftime("%d-%m-%Y")
        eur_rate = fetch_eur_rate(date_str, rates)
        eth_value = wei_to_eth(item["value"])
        eur_value = eth_value * eur_rate
        rows.append(
            {
                "utc_datetime": ts.strftime("%Y-%m-%d %H:%M:%S UTC"),
                "block_number": item.get("block_number", ""),
                "hash": item.get("hash", ""),
                "from": item.get("from", {}).get("hash", ""),
                "to": item.get("to", {}).get("hash", ""),
                "value_eth": format_decimal(eth_value, 18),
                "value_wei": item.get("value", "0"),
                "value_eur": format_decimal(eur_value, 2),
                "eur_rate": format_decimal(eur_rate, 6),
                "status": "success" if item.get("result") == "success" else "failed",
                "gas_used": item.get("gas_used", ""),
                "gas_price_wei": item.get("gas_price", ""),
            }
        )
    return rows


def write_csv(rows: list[dict[str, str]]) -> None:
    fields = [
        "utc_datetime",
        "block_number",
        "hash",
        "from",
        "to",
        "value_eth",
        "value_eur",
        "eur_rate",
        "value_wei",
        "status",
        "gas_used",
        "gas_price_wei",
    ]
    with CSV_PATH.open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def month_summary(rows: list[dict[str, str]]) -> list[tuple[str, int, Decimal, Decimal]]:
    buckets: dict[str, list[dict[str, str]]] = defaultdict(list)
    for tx in rows:
        month = tx["utc_datetime"][:7]
        buckets[month].append(tx)
    summary: list[tuple[str, int, Decimal, Decimal]] = []
    for month, txs in sorted(buckets.items()):
        total_eth = sum(wei_to_eth(tx["value_wei"]) for tx in txs)
        total_eur = sum(Decimal(tx["value_eur"]) for tx in txs)
        summary.append((month, len(txs), total_eth, total_eur))
    return summary


def build_html(rows: list[dict[str, str]]) -> str:
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    total_eth = sum(wei_to_eth(tx["value_wei"]) for tx in rows)
    total_eur = sum(Decimal(tx["value_eur"]) for tx in rows)
    first_dt = datetime.fromisoformat(rows[0]["utc_datetime"].replace(" UTC", "+00:00")) if rows else None
    last_dt = datetime.fromisoformat(rows[-1]["utc_datetime"].replace(" UTC", "+00:00")) if rows else None
    successful = sum(1 for tx in rows if tx["status"] == "success")
    failed = len(rows) - successful
    range_text = (
        f"{first_dt.strftime('%b %-d, %Y')} to {last_dt.strftime('%b %-d, %Y')}"
        if first_dt and last_dt
        else "No matching transfers"
    )

    month_rows = []
    for month, count, eth_value, eur_value in month_summary(rows):
        month_rows.append(
            "<tr>"
            f"<td>{html.escape(month)}</td>"
            f"<td class='num'>{count}</td>"
            f"<td class='num'>{html.escape(format_decimal(eth_value, 12))}</td>"
            f"<td class='num'>{html.escape(format_decimal(eur_value, 2))}</td>"
            "</tr>"
        )

    tx_rows = []
    for idx, tx in enumerate(rows, 1):
        tx_rows.append(
            "<tr>"
            f"<td class='num'>{idx}</td>"
            f"<td>{html.escape(tx['utc_datetime'][:16])}</td>"
            f"<td class='num'>{html.escape(tx['block_number'])}</td>"
            f"<td class='mono hash'><a href='{BLOCKSCOUT_TX}{html.escape(tx['hash'])}'>{html.escape(short_hash(tx['hash']))}</a></td>"
            f"<td class='num'>{html.escape(tx['value_eth'])}</td>"
            f"<td class='num'>{html.escape(tx['value_eur'])}</td>"
            f"<td class='num'>{html.escape(tx['eur_rate'])}</td>"
            f"<td class='status'>{html.escape(tx['status'])}</td>"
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
      <h1>2024 ETH Transfers From pay.eth</h1>
      <p class="subtitle">Native ETH transfers from {html.escape(SOURCE)} to {html.escape(DESTINATION)}, filtered to 2024 and converted to EUR at send time.</p>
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
          <span class="metric-value">{html.escape(format_decimal(total_eth, 12))}</span>
          <span class="metric-label">total ETH sent</span>
        </div>
        <div class="metric">
          <span class="metric-value">€{html.escape(format_decimal(total_eur, 2))}</span>
          <span class="metric-label">total EUR value</span>
        </div>
        <div class="metric">
          <span class="metric-value">{range_text}</span>
          <span class="metric-label">UTC date range</span>
        </div>
      </div>
      <div class="cover-footer">
        <span>Generated {generated}</span>
        <span>Source: eth.blockscout.com + CoinGecko</span>
      </div>
    </div>
  </section>

  <main class="content">
    <h2>Summary</h2>
    <p class="note">Scope: 2024 native ETH transactions from the source address to the destination address. Values are converted to EUR using CoinGecko historical daily prices on the send date.</p>

    <div class="summary-grid">
      <div class="summary-card"><strong>{len(rows)}</strong><span>matching transactions</span></div>
      <div class="summary-card"><strong>{html.escape(format_decimal(total_eth, 12))}</strong><span>total ETH sent</span></div>
      <div class="summary-card"><strong>€{html.escape(format_decimal(total_eur, 2))}</strong><span>total EUR value</span></div>
      <div class="summary-card"><strong>{successful}</strong><span>successful transactions</span></div>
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
      <thead><tr><th>Month</th><th class="num">Transactions</th><th class="num">ETH value</th><th class="num">EUR value</th></tr></thead>
      <tbody>
        {''.join(month_rows)}
      </tbody>
    </table>

    <h2 class="break-before">Transactions</h2>
    <p class="small">All times are UTC. Hashes link to Blockscout transaction pages.</p>
    <table class="tx-table">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>UTC date</th>
          <th class="num">Block</th>
          <th>Tx hash</th>
          <th class="num">ETH</th>
          <th class="num">EUR</th>
          <th class="num">EUR/ETH</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {''.join(tx_rows)}
      </tbody>
    </table>
  </main>
</body>
</html>"""


def main() -> None:
    items = fetch_blockscout_transactions()
    rows = build_rows(items)
    write_csv(rows)
    HTML_PATH.write_text(build_html(rows), encoding="utf-8")
    HTML(filename=str(HTML_PATH)).write_pdf(str(PDF_PATH))
    print(f"wrote {PDF_PATH}")
    print(f"wrote {HTML_PATH}")
    print(f"wrote {CSV_PATH}")
    print(f"transactions: {len(rows)}")
    total_eth = sum(wei_to_eth(tx["value_wei"]) for tx in rows)
    total_eur = sum(Decimal(tx["value_eur"]) for tx in rows)
    print(f"total ETH: {format_decimal(total_eth, 18)}")
    print(f"total EUR: €{format_decimal(total_eur, 2)}")


if __name__ == "__main__":
    main()
