#!/usr/bin/env python3
from __future__ import annotations

import csv
import html
import json
import urllib.parse
import urllib.request
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from weasyprint import HTML


SENDER = "0x9d31e30003f253563ff108bc60b16fdf2c93abb5"
RECIPIENT = "0x7D1C0B09aC3adDd7577e01e98F1599569245aED1"
RECIPIENT_LOWER = RECIPIENT.lower()
PERIOD_START = "2024-01-01 00:00:00"
PERIOD_END = "2024-12-31 23:59:59"
OUT_DIR = Path("reports/eth-transfer-2024")
BASE_NAME = "eth-transactions-2024-0x9d31-to-0x7d1c-amounts-omitted"
BLOCKCHAIR_DOCS_URL = "https://blockchair.com/api/docs"


@dataclass(frozen=True)
class ReportPaths:
    json: Path
    csv: Path
    html: Path
    pdf: Path


def report_paths() -> ReportPaths:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    return ReportPaths(
        json=OUT_DIR / f"{BASE_NAME}.json",
        csv=OUT_DIR / f"{BASE_NAME}.csv",
        html=OUT_DIR / f"{BASE_NAME}.html",
        pdf=OUT_DIR / f"{BASE_NAME}.pdf",
    )


def fetch_transactions() -> tuple[list[dict[str, Any]], dict[str, Any], str]:
    query = (
        f"sender({SENDER}),"
        f"recipient({RECIPIENT}),"
        f"time({PERIOD_START}..{PERIOD_END})"
    )
    params = urllib.parse.urlencode(
        {
            "q": query,
            "s": "time(asc)",
            "limit": "100",
        }
    )
    url = f"https://api.blockchair.com/ethereum/transactions?{params}"
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        payload = json.loads(response.read().decode("utf-8"))

    context = payload.get("context", {})
    if context.get("code") != 200:
        raise RuntimeError(f"Blockchair returned non-200 context: {context!r}")

    rows = payload.get("data", [])
    total_rows = context.get("total_rows")
    if total_rows is not None and int(total_rows) != len(rows):
        raise RuntimeError(
            f"Expected {total_rows} rows from Blockchair but received {len(rows)}. "
            "Pagination is needed before rendering."
        )
    return rows, context, url


def parse_utc(ts: str) -> datetime:
    return datetime.strptime(ts, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)


def short_hash(tx_hash: str) -> str:
    return f"{tx_hash[:10]}...{tx_hash[-8:]}"


def sanitize_transactions(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    sanitized: list[dict[str, Any]] = []
    for index, row in enumerate(rows, start=1):
        timestamp = parse_utc(row["time"])
        input_hex = row.get("input_hex") or ""
        input_summary = "None"
        if input_hex:
            byte_count = max((len(input_hex) - 2) // 2, 0) if input_hex.startswith("0x") else len(input_hex) // 2
            input_summary = f"{byte_count} bytes"

        sanitized.append(
            {
                "number": index,
                "timestamp_utc": timestamp.isoformat(),
                "date": timestamp.strftime("%Y-%m-%d"),
                "time_utc": timestamp.strftime("%H:%M:%S"),
                "month": timestamp.strftime("%b"),
                "hash": row["hash"],
                "hash_short": short_hash(row["hash"]),
                "block_number": int(row["block_id"]),
                "status": "Failed" if row.get("failed") else "Successful",
                "type": str(row.get("type", "")).title() or "Transaction",
                "nonce": int(row["nonce"]),
                "call_count": int(row.get("call_count") or 0),
                "input": input_summary,
                "explorer_url": f"https://blockchair.com/ethereum/transaction/{row['hash']}",
            }
        )
    return sanitized


def build_summary(transactions: list[dict[str, Any]], context: dict[str, Any], api_url: str) -> dict[str, Any]:
    month_counts = Counter(tx["month"] for tx in transactions)
    status_counts = Counter(tx["status"] for tx in transactions)
    first = transactions[0] if transactions else None
    last = transactions[-1] if transactions else None
    return {
        "chain": "Ethereum mainnet",
        "scope": "Transactions where sender and recipient match the requested addresses exactly.",
        "sender": SENDER,
        "recipient": RECIPIENT,
        "period_start_utc": PERIOD_START,
        "period_end_utc": PERIOD_END,
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
        "source": "Blockchair API",
        "source_docs_url": BLOCKCHAIR_DOCS_URL,
        "source_query_url": api_url,
        "source_total_rows": context.get("total_rows"),
        "transaction_count": len(transactions),
        "successful_count": status_counts.get("Successful", 0),
        "failed_count": status_counts.get("Failed", 0),
        "first_transaction_utc": first["timestamp_utc"] if first else None,
        "last_transaction_utc": last["timestamp_utc"] if last else None,
        "month_counts": {month: month_counts.get(month, 0) for month in ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]},
        "omission_note": "Amounts and fee fields are omitted by request.",
    }


def write_json(path: Path, summary: dict[str, Any], transactions: list[dict[str, Any]]) -> None:
    path.write_text(
        json.dumps({"summary": summary, "transactions": transactions}, indent=2),
        encoding="utf-8",
    )


def write_csv(path: Path, transactions: list[dict[str, Any]]) -> None:
    columns = [
        "number",
        "date",
        "time_utc",
        "block_number",
        "status",
        "type",
        "nonce",
        "call_count",
        "input",
        "hash",
        "explorer_url",
    ]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        for tx in transactions:
            writer.writerow({column: tx[column] for column in columns})


def e(value: Any) -> str:
    return html.escape(str(value))


def address_box(label: str, address: str) -> str:
    return f"""
      <div class="address-box">
        <div class="label">{e(label)}</div>
        <div class="address">{e(address)}</div>
      </div>
    """


def metric(label: str, value: Any, detail: str) -> str:
    return f"""
      <div class="metric">
        <div class="metric-label">{e(label)}</div>
        <div class="metric-number">{e(value)}</div>
        <div class="metric-detail">{e(detail)}</div>
      </div>
    """


def render_month_rows(month_counts: dict[str, int]) -> str:
    max_count = max(month_counts.values()) if month_counts else 1
    rows = []
    for month, count in month_counts.items():
        pct = 0 if max_count == 0 else round((count / max_count) * 100, 2)
        rows.append(
            f"""
              <div class="month-row">
                <div class="month-label">{e(month)}</div>
                <div class="bar-track"><div class="bar-fill" style="width: {pct}%"></div></div>
                <div class="month-count">{count}</div>
              </div>
            """
        )
    return "\n".join(rows)


def render_transaction_rows(transactions: list[dict[str, Any]]) -> str:
    rows = []
    for tx in transactions:
        rows.append(
            f"""
              <tr>
                <td class="num">{tx['number']}</td>
                <td>{e(tx['date'])}<span class="sub">{e(tx['time_utc'])} UTC</span></td>
                <td class="mono">{tx['block_number']}</td>
                <td><span class="status {e(tx['status'].lower())}">{e(tx['status'])}</span></td>
                <td>{e(tx['type'])}<span class="sub">Nonce {tx['nonce']} / Calls {tx['call_count']}</span></td>
                <td>{e(tx['input'])}</td>
                <td class="hash"><a href="{e(tx['explorer_url'])}">{e(tx['hash'])}</a></td>
              </tr>
            """
        )
    return "\n".join(rows)


def build_html(summary: dict[str, Any], transactions: list[dict[str, Any]]) -> str:
    month_rows = render_month_rows(summary["month_counts"])
    tx_rows = render_transaction_rows(transactions)
    return f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>2024 Ethereum Transaction Report</title>
  <style>
    @page {{
      size: A4 landscape;
      margin: 15mm 13mm 14mm;
      @bottom-left {{
        color: #7b8394;
        content: "Ethereum mainnet transaction report";
        font-size: 8px;
      }}
      @bottom-right {{
        color: #7b8394;
        content: "Page " counter(page) " of " counter(pages);
        font-size: 8px;
      }}
    }}
    * {{ box-sizing: border-box; }}
    body {{
      color: #182033;
      font-family: "Inter", "Arial", sans-serif;
      font-size: 10px;
      line-height: 1.35;
      margin: 0;
    }}
    a {{ color: inherit; text-decoration: none; }}
    .cover {{
      min-height: 170mm;
      padding: 9mm 8mm;
      position: relative;
    }}
    .cover:before {{
      background: linear-gradient(135deg, #101828 0%, #1f3b57 48%, #31615f 100%);
      border-radius: 16px;
      content: "";
      height: 76mm;
      left: 0;
      position: absolute;
      right: 0;
      top: 0;
      z-index: -1;
    }}
    .eyebrow {{
      color: #bfe4da;
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 1px;
      text-transform: uppercase;
    }}
    h1 {{
      color: #ffffff;
      font-size: 34px;
      line-height: 1.04;
      margin: 7mm 0 3mm;
      max-width: 190mm;
    }}
    .subtitle {{
      color: #d9e4ea;
      font-size: 12px;
      max-width: 210mm;
    }}
    .cover-grid {{
      display: grid;
      gap: 5mm;
      grid-template-columns: 1.3fr .7fr;
      margin-top: 14mm;
    }}
    .panel {{
      background: #ffffff;
      border: 1px solid #dde4ee;
      border-radius: 8px;
      box-shadow: 0 10px 24px rgba(20, 31, 48, .09);
      padding: 6mm;
    }}
    .address-grid {{
      display: grid;
      gap: 4mm;
      grid-template-columns: 1fr 1fr;
    }}
    .address-box {{
      background: #f6f8fb;
      border: 1px solid #e2e8f0;
      border-radius: 7px;
      padding: 4mm;
    }}
    .label, .metric-label, .section-label {{
      color: #667085;
      font-size: 8px;
      font-weight: 800;
      letter-spacing: .5px;
      text-transform: uppercase;
    }}
    .address {{
      color: #172033;
      font-family: "JetBrains Mono", "Courier New", monospace;
      font-size: 9px;
      overflow-wrap: anywhere;
      padding-top: 2mm;
    }}
    .metrics {{
      display: grid;
      gap: 4mm;
      grid-template-columns: repeat(3, 1fr);
      margin-top: 5mm;
    }}
    .metric {{
      border-left: 3px solid #2f6f69;
      padding-left: 3mm;
    }}
    .metric-number {{
      color: #101828;
      font-size: 25px;
      font-weight: 800;
      margin-top: 1mm;
    }}
    .metric-detail {{ color: #6a7382; font-size: 9px; }}
    .note {{
      background: #f1f7f5;
      border: 1px solid #cce2da;
      border-radius: 7px;
      color: #22524c;
      font-size: 9.5px;
      margin-top: 5mm;
      padding: 3mm 4mm;
    }}
    .source {{
      color: #667085;
      font-size: 8.5px;
      margin-top: 4mm;
    }}
    .month-row {{
      align-items: center;
      display: grid;
      gap: 3mm;
      grid-template-columns: 10mm 1fr 10mm;
      margin: 2.25mm 0;
    }}
    .month-label, .month-count {{ color: #344054; font-weight: 700; }}
    .month-count {{ text-align: right; }}
    .bar-track {{
      background: #e8edf3;
      border-radius: 20px;
      height: 5mm;
      overflow: hidden;
    }}
    .bar-fill {{
      background: linear-gradient(90deg, #2f6f69, #76a083);
      border-radius: 20px;
      height: 100%;
    }}
    .ledger {{
      break-before: page;
    }}
    .ledger h2 {{
      color: #101828;
      font-size: 20px;
      margin: 0 0 2mm;
    }}
    .ledger-meta {{
      color: #667085;
      display: flex;
      font-size: 9px;
      justify-content: space-between;
      margin-bottom: 4mm;
    }}
    table {{
      border-collapse: collapse;
      width: 100%;
    }}
    thead {{
      display: table-header-group;
    }}
    th {{
      background: #172033;
      color: #ffffff;
      font-size: 8px;
      letter-spacing: .45px;
      padding: 2.6mm 2mm;
      text-align: left;
      text-transform: uppercase;
    }}
    td {{
      border-bottom: 1px solid #e5eaf1;
      padding: 2.4mm 2mm;
      vertical-align: top;
    }}
    tbody tr:nth-child(even) td {{ background: #f8fafc; }}
    .num {{
      color: #667085;
      font-weight: 800;
      text-align: right;
      width: 8mm;
    }}
    .mono, .hash {{
      font-family: "JetBrains Mono", "Courier New", monospace;
      font-size: 8.1px;
    }}
    .hash {{
      overflow-wrap: anywhere;
      width: 86mm;
    }}
    .sub {{
      color: #7b8394;
      display: block;
      font-size: 7.8px;
      margin-top: 1mm;
    }}
    .status {{
      border-radius: 999px;
      display: inline-block;
      font-size: 8px;
      font-weight: 800;
      padding: 1mm 2mm;
    }}
    .status.successful {{
      background: #e6f4ef;
      color: #166451;
    }}
    .status.failed {{
      background: #fce8e8;
      color: #9f2525;
    }}
  </style>
</head>
<body>
  <section class="cover">
    <div class="eyebrow">{e(summary['chain'])}</div>
    <h1>2024 Transaction Report</h1>
    <div class="subtitle">Direct transactions from the requested sender to recipient during calendar year 2024. Amounts and fee fields are omitted by request.</div>

    <div class="cover-grid">
      <div class="panel">
        <div class="address-grid">
          {address_box("Sender", summary["sender"])}
          {address_box("Recipient", summary["recipient"])}
        </div>
        <div class="metrics">
          {metric("Matches", summary["transaction_count"], "filtered transaction rows")}
          {metric("Successful", summary["successful_count"], "confirmed without failure")}
          {metric("Failed", summary["failed_count"], "reported as failed")}
        </div>
        <div class="note">{e(summary['omission_note'])}</div>
        <div class="source">
          Period: {e(summary['period_start_utc'])} UTC through {e(summary['period_end_utc'])} UTC.
          Generated: {e(summary['generated_at_utc'])}.
          Source: <a href="{e(summary['source_docs_url'])}">{e(summary['source'])}</a>.
        </div>
      </div>
      <div class="panel">
        <div class="section-label">Monthly Activity</div>
        {month_rows}
      </div>
    </div>
  </section>

  <section class="ledger">
    <h2>Transaction Ledger</h2>
    <div class="ledger-meta">
      <span>Scope: {e(summary['scope'])}</span>
      <span>{summary['transaction_count']} rows</span>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Timestamp</th>
          <th>Block</th>
          <th>Status</th>
          <th>Type</th>
          <th>Input</th>
          <th>Transaction Hash</th>
        </tr>
      </thead>
      <tbody>
        {tx_rows}
      </tbody>
    </table>
  </section>
</body>
</html>
"""


def main() -> None:
    paths = report_paths()
    rows, context, api_url = fetch_transactions()
    transactions = sanitize_transactions(rows)
    summary = build_summary(transactions, context, api_url)

    write_json(paths.json, summary, transactions)
    write_csv(paths.csv, transactions)
    html_doc = build_html(summary, transactions)
    paths.html.write_text(html_doc, encoding="utf-8")
    HTML(string=html_doc, base_url=str(Path.cwd())).write_pdf(paths.pdf)

    print(f"Transactions: {summary['transaction_count']}")
    print(f"PDF: {paths.pdf}")
    print(f"HTML: {paths.html}")
    print(f"JSON: {paths.json}")
    print(f"CSV: {paths.csv}")


if __name__ == "__main__":
    main()
