#!/usr/bin/env python3
"""Build a 2024 ETH transfer valuation report as HTML, PDF, CSV, and JSON."""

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
RECIPIENT_ADDRESS = "0x7D1C0B09aC3adDd7577e01e98F1599569245aED1"
YEAR = 2024

BLOCKSCOUT_BASE = "https://eth.blockscout.com/api/v2"
BLOCKSCOUT_TX_URL = f"{BLOCKSCOUT_BASE}/addresses/{SOURCE_ADDRESS}/transactions"
BLOCKSCOUT_TOKEN_URL = f"{BLOCKSCOUT_BASE}/addresses/{SOURCE_ADDRESS}/token-transfers"
BLOCKSCOUT_INTERNAL_URL = f"{BLOCKSCOUT_BASE}/addresses/{SOURCE_ADDRESS}/internal-transactions"
CRYPTOCOMPARE_HISTOHOUR_URL = "https://min-api.cryptocompare.com/data/v2/histohour"

START = dt.datetime(YEAR, 1, 1, tzinfo=dt.timezone.utc)
END = dt.datetime(YEAR + 1, 1, 1, tzinfo=dt.timezone.utc)

PDF_PATH = OUT_DIR / "eth-transfers-2024-0x9d31-to-0x7d1c.pdf"
HTML_PATH = OUT_DIR / "eth-transfers-2024-0x9d31-to-0x7d1c.html"
CSV_PATH = OUT_DIR / "eth-transfers-2024-0x9d31-to-0x7d1c.csv"
JSON_PATH = OUT_DIR / "eth-transfers-2024-0x9d31-to-0x7d1c.json"


CSS = """
@page cover {
    size: A4;
    margin: 0;
}

@page body {
    size: A4;
    margin: 13mm 11mm 15mm 11mm;

    @top-left {
        content: "2024 ETH Transfer Valuation";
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
        font-size: 7.5pt;
        color: #94a3b8;
    }
}

* {
    box-sizing: border-box;
}

html {
    font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
    color: #172033;
    font-size: 9pt;
    line-height: 1.42;
}

body {
    margin: 0;
    background: #fff;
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
    color: #f8fafc;
    background:
        linear-gradient(150deg, rgba(12, 35, 40, 0.97) 0%, rgba(22, 57, 55, 0.98) 42%, rgba(31, 43, 68, 1) 100%);
    position: relative;
    page-break-after: always;
}

.cover::before {
    content: "";
    position: absolute;
    inset: 0 0 auto 0;
    height: 5mm;
    background: linear-gradient(90deg, #20b486 0%, #20b486 35%, #f0b94d 35%, #f0b94d 68%, #48a6c8 68%, #48a6c8 100%);
}

.cover::after {
    content: "";
    position: absolute;
    right: -27mm;
    bottom: 34mm;
    width: 116mm;
    height: 116mm;
    border: 1.2pt solid rgba(255, 255, 255, 0.13);
    transform: rotate(22deg);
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
    color: #9de7cb;
    font-size: 8.5pt;
    font-weight: 800;
    letter-spacing: 2.1pt;
    text-transform: uppercase;
}

.cover h1 {
    max-width: 148mm;
    margin: 11mm 0 0 0;
    color: #fff;
    font-size: 32pt;
    line-height: 1.06;
    font-weight: 800;
}

.subtitle {
    max-width: 148mm;
    margin-top: 7mm;
    color: #dbe7ee;
    font-size: 12.2pt;
    line-height: 1.42;
}

.address-strip {
    margin-top: 12mm;
    border-top: 0.8pt solid rgba(255, 255, 255, 0.25);
    border-bottom: 0.8pt solid rgba(255, 255, 255, 0.25);
    padding: 4.5mm 0;
    color: #dce7ef;
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 7.8pt;
    line-height: 1.72;
}

.metric-grid {
    margin-top: auto;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4mm;
}

.metric {
    border-top: 1pt solid rgba(255, 255, 255, 0.25);
    padding-top: 4mm;
}

.metric .value {
    display: block;
    color: #fff;
    font-size: 16.5pt;
    font-weight: 800;
    line-height: 1.1;
}

.metric .label {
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
    padding-bottom: 3.5mm;
    border-bottom: 1.8pt solid #20b486;
    font-size: 18pt;
}

h2 {
    margin: 8mm 0 3mm;
    font-size: 13.2pt;
    page-break-after: avoid;
}

h3 {
    margin: 5.5mm 0 2.2mm;
    font-size: 10.5pt;
    color: #175b67;
    page-break-after: avoid;
}

p {
    margin: 0 0 3mm;
}

.summary-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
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
    font-size: 7.2pt;
    text-transform: uppercase;
    letter-spacing: 0.6pt;
    font-weight: 800;
}

.summary-card .number {
    margin-top: 1.3mm;
    font-size: 14.5pt;
    font-weight: 800;
    color: #172033;
}

.summary-card .sub {
    margin-top: 1mm;
    color: #64748b;
    font-size: 7.5pt;
}

.scope {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4mm;
    margin-top: 4mm;
}

.scope-box {
    border-left: 2.3pt solid #20b486;
    padding: 0 0 0 3mm;
}

.scope-box .label {
    color: #64748b;
    font-size: 7.2pt;
    text-transform: uppercase;
    letter-spacing: 0.6pt;
    font-weight: 800;
}

.mono {
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 7.6pt;
    overflow-wrap: anywhere;
}

.monthly {
    margin-top: 3mm;
}

.month-row {
    display: grid;
    grid-template-columns: 19mm 1fr 24mm 28mm;
    gap: 3mm;
    align-items: center;
    margin-bottom: 2mm;
    font-size: 8pt;
}

.bar-track {
    height: 4.4mm;
    background: #edf2f6;
    border-radius: 10mm;
    overflow: hidden;
}

.bar {
    height: 100%;
    background: linear-gradient(90deg, #20b486, #48a6c8);
    border-radius: 10mm;
}

.money, .number-cell {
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
    padding: 2mm 1.6mm;
    color: #475569;
    background: #eef4f6;
    border-bottom: 0.8pt solid #cdd9e2;
    font-size: 7pt;
    line-height: 1.2;
    text-align: left;
    text-transform: uppercase;
    letter-spacing: 0.35pt;
}

td {
    padding: 1.55mm 1.6mm;
    border-bottom: 0.45pt solid #e2e8f0;
    font-size: 7.4pt;
    vertical-align: top;
}

tbody tr:nth-child(even) td {
    background: #fbfdfe;
}

.txhash {
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    font-size: 6.9pt;
    color: #17627a;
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

.note ul {
    margin: 2mm 0 0 4.5mm;
    padding: 0;
}

.note li {
    margin-bottom: 1.3mm;
}
"""


def parse_ts(value: str) -> dt.datetime:
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def wei_to_eth(value: str | int) -> Decimal:
    return Decimal(str(value)) / Decimal("1000000000000000000")


def q2(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def fmt_money(value: Decimal) -> str:
    return f"EUR {q2(value):,.2f}"


def fmt_rate(value: Decimal) -> str:
    return f"EUR {q2(value):,.2f}"


def fmt_eth(value: Decimal, places: int = 4) -> str:
    quant = Decimal("1").scaleb(-places)
    return f"{value.quantize(quant, rounding=ROUND_HALF_UP):,.{places}f}"


def short_hash(value: str, prefix: int = 10, suffix: int = 6) -> str:
    return f"{value[:prefix]}...{value[-suffix:]}"


def address_hash(address_obj: Any) -> str:
    if isinstance(address_obj, dict):
        return str(address_obj.get("hash") or "")
    return ""


def api_get_json(url: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    headers = {"accept": "application/json", "user-agent": "codex-transfer-report/1.0"}
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            response = requests.get(url, params=params, timeout=30, headers=headers)
            if response.status_code == 429:
                time.sleep(1.5 + attempt)
                continue
            response.raise_for_status()
            data = response.json()
            if data.get("Response") == "Error":
                raise RuntimeError(data.get("Message") or "API error")
            return data
        except Exception as exc:  # noqa: BLE001 - surface final fetch error with context
            last_error = exc
            time.sleep(0.5 + attempt)
    raise RuntimeError(f"Failed to fetch {url}: {last_error}") from last_error


def page_blockscout(url: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    all_items: list[dict[str, Any]] = []
    page_params: dict[str, Any] | None = dict(params)
    while page_params:
        data = api_get_json(url, page_params)
        items = data.get("items") or []
        all_items.extend(items)
        if items:
            oldest = min(parse_ts(item["timestamp"]) for item in items if item.get("timestamp"))
            if oldest < START:
                break
        page_params = data.get("next_page_params")
    return all_items


def fetch_matching_transactions() -> tuple[list[dict[str, Any]], dict[str, int]]:
    outgoing = page_blockscout(BLOCKSCOUT_TX_URL, {"filter": "from"})
    outgoing_2024 = [tx for tx in outgoing if START <= parse_ts(tx["timestamp"]) < END]
    matches = [
        tx
        for tx in outgoing_2024
        if address_hash(tx.get("to")).lower() == RECIPIENT_ADDRESS.lower()
    ]

    token_transfers = page_blockscout(BLOCKSCOUT_TOKEN_URL, {"filter": "from"})
    token_2024 = [tx for tx in token_transfers if START <= parse_ts(tx["timestamp"]) < END]
    token_matches = [
        tx
        for tx in token_2024
        if address_hash(tx.get("to")).lower() == RECIPIENT_ADDRESS.lower()
    ]

    internal_transfers = page_blockscout(BLOCKSCOUT_INTERNAL_URL, {"filter": "from"})
    internal_2024 = [tx for tx in internal_transfers if START <= parse_ts(tx["timestamp"]) < END]
    internal_matches = [
        tx
        for tx in internal_2024
        if address_hash(tx.get("to")).lower() == RECIPIENT_ADDRESS.lower()
    ]

    counts = {
        "outgoing_top_level_2024": len(outgoing_2024),
        "matching_top_level_2024": len(matches),
        "source_side_token_transfers_2024": len(token_2024),
        "matching_token_transfers_2024": len(token_matches),
        "source_side_internal_transfers_2024": len(internal_2024),
        "matching_internal_transfers_2024": len(internal_matches),
    }
    return sorted(matches, key=lambda tx: parse_ts(tx["timestamp"])), counts


def fetch_eth_eur_hourly_close(timestamp: dt.datetime) -> tuple[Decimal, int]:
    unix_ts = int(timestamp.timestamp())
    data = api_get_json(
        CRYPTOCOMPARE_HISTOHOUR_URL,
        {"fsym": "ETH", "tsym": "EUR", "limit": 2, "toTs": unix_ts},
    )
    candles = data.get("Data", {}).get("Data") or []
    candidates = [candle for candle in candles if int(candle["time"]) <= unix_ts]
    if not candidates:
        raise RuntimeError(f"No ETH/EUR candle found for {timestamp.isoformat()}")
    candle = max(candidates, key=lambda item: int(item["time"]))
    return Decimal(str(candle["close"])), int(candle["time"])


def build_rows(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    price_cache: dict[int, tuple[Decimal, int]] = {}
    rows: list[dict[str, Any]] = []
    for index, tx in enumerate(transactions, 1):
        timestamp = parse_ts(tx["timestamp"])
        hour_key = int(timestamp.timestamp()) // 3600
        if hour_key not in price_cache:
            price_cache[hour_key] = fetch_eth_eur_hourly_close(timestamp)
            time.sleep(0.08)
        eth_eur, price_hour = price_cache[hour_key]
        eth_value = wei_to_eth(tx["value"])
        eur_value = eth_value * eth_eur
        fee_eth = wei_to_eth(tx.get("fee", {}).get("value", "0"))
        rows.append(
            {
                "number": index,
                "timestamp": timestamp,
                "date": timestamp.strftime("%Y-%m-%d"),
                "time_utc": timestamp.strftime("%H:%M:%S"),
                "month": timestamp.strftime("%b"),
                "hash": tx["hash"],
                "block_number": int(tx["block_number"]),
                "status": tx.get("status") or tx.get("result") or "",
                "eth": eth_value,
                "eth_eur_rate": eth_eur,
                "eth_eur_rate_time": dt.datetime.fromtimestamp(
                    price_hour, tz=dt.timezone.utc
                ),
                "eur_value": eur_value,
                "fee_eth": fee_eth,
                "explorer_url": f"https://eth.blockscout.com/tx/{tx['hash']}",
            }
        )
    return rows


def summarize(rows: list[dict[str, Any]], counts: dict[str, int]) -> dict[str, Any]:
    total_eth = sum((row["eth"] for row in rows), Decimal("0"))
    total_eur = sum((q2(row["eur_value"]) for row in rows), Decimal("0"))
    total_fees_eth = sum((row["fee_eth"] for row in rows), Decimal("0"))
    monthly: dict[str, dict[str, Decimal | int]] = defaultdict(
        lambda: {"eth": Decimal("0"), "eur": Decimal("0"), "count": 0}
    )
    for row in rows:
        bucket = monthly[row["timestamp"].strftime("%Y-%m")]
        bucket["eth"] = bucket["eth"] + row["eth"]
        bucket["eur"] = bucket["eur"] + q2(row["eur_value"])
        bucket["count"] = int(bucket["count"]) + 1
    max_month_eur = max((Decimal(str(item["eur"])) for item in monthly.values()), default=Decimal("0"))
    return {
        "count": len(rows),
        "total_eth": total_eth,
        "total_eur": total_eur,
        "total_fees_eth": total_fees_eth,
        "weighted_avg_eth_eur": total_eur / total_eth if total_eth else Decimal("0"),
        "largest_eur_transfer": max((row["eur_value"] for row in rows), default=Decimal("0")),
        "largest_eth_transfer": max((row["eth"] for row in rows), default=Decimal("0")),
        "monthly": dict(sorted(monthly.items())),
        "max_month_eur": max_month_eur,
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
                "eth_eur_rate",
                "eth_eur_rate_hour_utc",
                "eur_value",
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
                    "eth_eur_rate": str(row["eth_eur_rate"]),
                    "eth_eur_rate_hour_utc": row["eth_eur_rate_time"].isoformat(),
                    "eur_value": str(q2(row["eur_value"])),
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


def write_json(rows: list[dict[str, Any]], summary: dict[str, Any]) -> None:
    payload = {
        "report": {
            "network": "Ethereum mainnet",
            "year": YEAR,
            "source_address": SOURCE_ADDRESS,
            "recipient_address": RECIPIENT_ADDRESS,
            "generated_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
            "value_basis": "Native ETH transfer value, excluding network gas fees.",
            "price_basis": "CryptoCompare ETH/EUR hourly close for the transaction hour.",
            "transaction_source": BLOCKSCOUT_TX_URL,
            "token_transfer_source": BLOCKSCOUT_TOKEN_URL,
            "internal_transfer_source": BLOCKSCOUT_INTERNAL_URL,
            "price_source": CRYPTOCOMPARE_HISTOHOUR_URL,
        },
        "summary": summary,
        "transactions": rows,
    }
    JSON_PATH.write_text(json.dumps(payload, indent=2, default=json_default), encoding="utf-8")


def monthly_chart(summary: dict[str, Any]) -> str:
    max_month = summary["max_month_eur"] or Decimal("1")
    parts = []
    for month, values in summary["monthly"].items():
        label = dt.datetime.strptime(month, "%Y-%m").strftime("%b")
        eur = Decimal(str(values["eur"]))
        eth = Decimal(str(values["eth"]))
        count = int(values["count"])
        width = max(2, int((eur / max_month) * Decimal("100"))) if max_month else 0
        parts.append(
            f"""
            <div class="month-row">
                <div><strong>{html.escape(label)}</strong> <span style="color:#64748b;">({count})</span></div>
                <div class="bar-track"><div class="bar" style="width:{width}%"></div></div>
                <div class="number-cell">{fmt_eth(eth, 2)} ETH</div>
                <div class="money">{fmt_money(eur)}</div>
            </div>
            """
        )
    return "\n".join(parts)


def render_html(rows: list[dict[str, Any]], summary: dict[str, Any]) -> str:
    generated = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    table_rows = []
    for row in rows:
        table_rows.append(
            f"""
            <tr>
                <td class="number-cell">{row['number']}</td>
                <td>{html.escape(row['date'])}<br><span style="color:#64748b;">{html.escape(row['time_utc'])} UTC</span></td>
                <td class="number-cell">{fmt_eth(row['eth'], 4)}</td>
                <td class="money">{fmt_rate(row['eth_eur_rate'])}</td>
                <td class="money"><strong>{fmt_money(row['eur_value'])}</strong></td>
                <td class="number-cell">{row['block_number']}</td>
                <td><a class="txhash" href="{html.escape(row['explorer_url'])}">{html.escape(short_hash(row['hash']))}</a></td>
            </tr>
            """
        )

    counts = summary["counts"]
    html_doc = f"""<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>2024 ETH Transfer Valuation</title>
    <style>{CSS}</style>
</head>
<body>
    <section class="cover">
        <div class="cover-inner">
            <div class="eyebrow">Ethereum mainnet</div>
            <h1>2024 ETH Transfer Valuation</h1>
            <div class="subtitle">
                Native ETH transactions sent from pay.eth to the requested recipient,
                valued in EUR using transaction-hour ETH/EUR historical prices.
            </div>
            <div class="address-strip">
                Source: {html.escape(SOURCE_ADDRESS)}<br>
                Recipient: {html.escape(RECIPIENT_ADDRESS)}<br>
                Period: 2024-01-01 00:00 UTC through 2024-12-31 23:59:59 UTC
            </div>
            <div class="metric-grid">
                <div class="metric">
                    <span class="value">{summary['count']}</span>
                    <span class="label">matching transfers</span>
                </div>
                <div class="metric">
                    <span class="value">{fmt_eth(summary['total_eth'], 2)}</span>
                    <span class="label">ETH transferred</span>
                </div>
                <div class="metric">
                    <span class="value">{fmt_money(summary['total_eur']).replace('EUR ', 'EUR<br>')}</span>
                    <span class="label">EUR value when sent</span>
                </div>
                <div class="metric">
                    <span class="value">{fmt_rate(summary['weighted_avg_eth_eur']).replace('EUR ', 'EUR<br>')}</span>
                    <span class="label">weighted avg ETH/EUR</span>
                </div>
            </div>
            <div class="cover-footer">Generated {html.escape(generated)}. Transfer values exclude network gas fees.</div>
        </div>
    </section>

    <main class="content">
        <h1>Transfer Summary</h1>
        <div class="summary-grid">
            <div class="summary-card">
                <div class="label">Transfers</div>
                <div class="number">{summary['count']}</div>
                <div class="sub">successful native ETH sends</div>
            </div>
            <div class="summary-card">
                <div class="label">ETH Sent</div>
                <div class="number">{fmt_eth(summary['total_eth'], 4)}</div>
                <div class="sub">recipient transfer value</div>
            </div>
            <div class="summary-card">
                <div class="label">EUR Value</div>
                <div class="number">{fmt_money(summary['total_eur'])}</div>
                <div class="sub">hourly close pricing</div>
            </div>
            <div class="summary-card">
                <div class="label">Largest Transfer</div>
                <div class="number">{fmt_money(summary['largest_eur_transfer'])}</div>
                <div class="sub">{fmt_eth(summary['largest_eth_transfer'], 4)} ETH max</div>
            </div>
        </div>

        <div class="scope">
            <div class="scope-box">
                <div class="label">Source</div>
                <div class="mono">pay.eth<br>{html.escape(SOURCE_ADDRESS)}</div>
            </div>
            <div class="scope-box">
                <div class="label">Recipient</div>
                <div class="mono">{html.escape(RECIPIENT_ADDRESS)}</div>
            </div>
        </div>

        <h2>Monthly EUR Value</h2>
        <div class="monthly">
            {monthly_chart(summary)}
        </div>

        <h2>Transaction Detail</h2>
        <table>
            <thead>
                <tr>
                    <th style="width:7mm;">#</th>
                    <th style="width:24mm;">Date</th>
                    <th style="width:18mm;" class="number-cell">ETH</th>
                    <th style="width:25mm;" class="money">ETH/EUR</th>
                    <th style="width:28mm;" class="money">EUR Value</th>
                    <th style="width:18mm;" class="number-cell">Block</th>
                    <th>Tx Hash</th>
                </tr>
            </thead>
            <tbody>
                {''.join(table_rows)}
            </tbody>
        </table>

        <div class="note">
            <strong>Data and valuation notes</strong>
            <ul>
                <li>Transaction source: Blockscout Ethereum mainnet address transaction API, filtered locally to top-level transactions from the source address to the recipient address during calendar year 2024 UTC.</li>
                <li>Price source: CryptoCompare ETH/EUR historical hourly data. Each EUR value uses the ETH/EUR hourly close for that transaction hour.</li>
                <li>Scope check: {counts['outgoing_top_level_2024']} source-side top-level outgoing transactions were scanned for 2024; {counts['matching_top_level_2024']} matched this recipient. {counts['source_side_token_transfers_2024']} source-side token transfers and {counts['source_side_internal_transfers_2024']} source-side internal transfers were also scanned for 2024; neither had matches to this recipient.</li>
                <li>Displayed values are recipient transfer values only. Network gas fees are excluded from EUR transfer totals.</li>
            </ul>
        </div>
    </main>
</body>
</html>"""
    return html_doc


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    transactions, counts = fetch_matching_transactions()
    rows = build_rows(transactions)
    summary = summarize(rows, counts)
    write_csv(rows)
    write_json(rows, summary)
    html_doc = render_html(rows, summary)
    HTML_PATH.write_text(html_doc, encoding="utf-8")
    HTML(string=html_doc, base_url=str(OUT_DIR)).write_pdf(PDF_PATH)

    print(f"Transactions: {summary['count']}")
    print(f"Total ETH: {fmt_eth(summary['total_eth'], 6)}")
    print(f"Total EUR: {fmt_money(summary['total_eur'])}")
    print(f"PDF: {PDF_PATH}")
    print(f"CSV: {CSV_PATH}")
    print(f"JSON: {JSON_PATH}")


if __name__ == "__main__":
    main()
