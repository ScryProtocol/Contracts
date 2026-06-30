#!/usr/bin/env python3
"""Render hire-payments.md into a styled HTML file and PDF."""

import html as html_lib
from pathlib import Path

import markdown
from weasyprint import HTML


ROOT = Path(__file__).parent
MD_PATH = ROOT / "hire-payments.md"
HTML_PATH = ROOT / "hire-payments.html"
PDF_PATH = ROOT / "hire-payments.pdf"


CSS = """
@page body {
    size: A4;
    margin: 18mm 16mm 18mm 16mm;

    @top-left {
        content: "Hire Payment & Role Scope Packet";
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8.5pt;
        color: #5c6778;
    }

    @top-right {
        content: "NDX at $5.00";
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8.5pt;
        color: #5c6778;
    }

    @bottom-center {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #7d8796;
    }
}

@page cover {
    size: A4;
    margin: 0;
}

* {
    box-sizing: border-box;
}

html {
    font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
    color: #172033;
    background: #ffffff;
    font-size: 9.8pt;
    line-height: 1.48;
}

body {
    margin: 0;
}

.cover {
    page: cover;
    width: 210mm;
    height: 297mm;
    padding: 24mm 23mm;
    color: #f7fafc;
    background:
        linear-gradient(135deg, rgba(8, 44, 63, 0.96) 0%, rgba(15, 28, 48, 0.98) 52%, rgba(15, 23, 42, 1) 100%);
    position: relative;
    overflow: hidden;
    page-break-after: always;
}

.cover::before {
    content: "";
    position: absolute;
    inset: 0;
    background:
        linear-gradient(90deg, #21a67a 0, #21a67a 34%, #e7b84b 34%, #e7b84b 68%, #4ea3c7 68%, #4ea3c7 100%);
    height: 4.5mm;
}

.cover::after {
    content: "";
    position: absolute;
    right: -42mm;
    top: 34mm;
    width: 122mm;
    height: 122mm;
    border: 1.2pt solid rgba(255, 255, 255, 0.14);
    transform: rotate(24deg);
}

.cover-inner {
    position: relative;
    z-index: 1;
    height: 100%;
    display: flex;
    flex-direction: column;
}

.eyebrow {
    margin-top: 18mm;
    color: #8bd5bd;
    font-size: 9pt;
    font-weight: 700;
    letter-spacing: 2.8pt;
    text-transform: uppercase;
}

.cover h1 {
    max-width: 138mm;
    margin: 11mm 0 0 0;
    color: #ffffff;
    font-size: 36pt;
    line-height: 1.04;
    font-weight: 750;
}

.cover .subtitle {
    max-width: 126mm;
    margin: 7mm 0 0 0;
    color: #d6e2ea;
    font-size: 13pt;
    line-height: 1.45;
}

.basis {
    display: inline-block;
    margin-top: 11mm;
    padding: 3.5mm 5mm;
    border: 1pt solid rgba(139, 213, 189, 0.55);
    color: #e8fff5;
    background: rgba(8, 44, 63, 0.35);
    font-size: 10pt;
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

.metric .value {
    display: block;
    color: #ffffff;
    font-size: 19pt;
    font-weight: 760;
    line-height: 1.12;
}

.metric .label {
    display: block;
    margin-top: 1.5mm;
    color: #c8d4de;
    font-size: 8.5pt;
    line-height: 1.35;
}

.cover-footer {
    margin-top: 12mm;
    padding-top: 5mm;
    border-top: 1pt solid rgba(255, 255, 255, 0.2);
    display: flex;
    justify-content: space-between;
    color: #bcc8d3;
    font-size: 9pt;
}

.content {
    page: body;
}

.content > h1:first-child {
    margin-top: 0;
}

h1, h2, h3 {
    color: #172033;
    line-height: 1.18;
}

h1 {
    font-size: 22pt;
    margin: 0 0 6mm 0;
    padding-bottom: 4mm;
    border-bottom: 2pt solid #21a67a;
}

h2 {
    font-size: 15pt;
    margin: 10mm 0 3.5mm;
    padding-top: 2mm;
    page-break-after: avoid;
}

h3 {
    font-size: 12.2pt;
    margin: 7mm 0 2mm;
    color: #0f5d77;
    page-break-after: avoid;
}

p {
    margin: 0 0 3.2mm;
}

ul {
    margin: 0 0 4mm 4.5mm;
    padding: 0;
}

li {
    margin: 0 0 1.7mm;
    padding-left: 1mm;
}

strong {
    color: #111827;
}

table {
    width: 100%;
    border-collapse: collapse;
    margin: 3mm 0 6mm;
    font-size: 8.1pt;
    page-break-inside: avoid;
}

th {
    background: #172033;
    color: #ffffff;
    font-weight: 700;
    text-align: left;
    padding: 6pt 6.5pt;
    border: 0.7pt solid #172033;
}

td {
    padding: 5.5pt 6.5pt;
    border: 0.7pt solid #d9e1ea;
    vertical-align: top;
}

tr:nth-child(even) td {
    background: #f6f8fb;
}

code {
    font-family: "DejaVu Sans Mono", "Liberation Mono", Consolas, monospace;
    font-size: 7.4pt;
    color: #243447;
    background: #edf3f7;
    border: 0.5pt solid #dbe5ec;
    border-radius: 2pt;
    padding: 0.6pt 1.7pt;
    word-break: break-all;
}

a {
    color: #0f6f8f;
    text-decoration: none;
    overflow-wrap: anywhere;
}

.content > p:nth-of-type(-n+3) {
    display: inline-block;
    margin: 0 2.2mm 2.6mm 0;
    padding: 2mm 3.4mm;
    border: 0.7pt solid #d5e2eb;
    border-left: 3pt solid #21a67a;
    border-radius: 2pt;
    background: #f7fafc;
    color: #233142;
    font-weight: 700;
}

.content > p:nth-of-type(3) {
    border-left-color: #e7b84b;
    background: #fff9eb;
}

.content > p:nth-of-type(4) {
    margin: 2mm 0 5mm;
    padding: 3mm 4mm;
    border-left: 3pt solid #4ea3c7;
    background: #eef7fb;
    color: #233142;
    font-weight: 700;
}
"""


def metadata_value(source: str, key: str, default: str) -> str:
    prefix = f"{key}:"
    for line in source.splitlines():
        if line.startswith(prefix):
            return line.split(":", 1)[1].strip()
    return default


def render() -> None:
    source = MD_PATH.read_text(encoding="utf-8")
    prepared = html_lib.escape(metadata_value(source, "Prepared", "2026-06-01"))
    basis = html_lib.escape(metadata_value(source, "Valuation basis", "NDX is carried at $5.00 throughout this packet."))
    body = markdown.markdown(source, extensions=["tables", "sane_lists"])
    html = f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8">
    <title>Hire Payment & Role Scope Packet</title>
  <style>{CSS}</style>
</head>
<body>
  <section class="cover">
    <div class="cover-inner">
      <div class="eyebrow">Hire review packet</div>
      <h1>Hire Payment & Role Scope Packet</h1>
      <p class="subtitle">Role scope, wallet recipients, observed direct payments, and stream or vesting status for Connor, Lito, and Laurence.</p>
      <div class="basis">Pricing basis: {basis}</div>
      <div class="metric-grid">
        <div class="metric">
          <span class="value">3</span>
          <span class="label">hires summarized</span>
        </div>
        <div class="metric">
          <span class="value">$163,800</span>
          <span class="label">direct stable + direct NDX value, excluding ETH</span>
        </div>
        <div class="metric">
          <span class="value">18.1 ETH</span>
          <span class="label">direct ETH payments, not converted to USD</span>
        </div>
        <div class="metric">
          <span class="value">$220,000</span>
          <span class="label">tracked NDX vesting allocations at $5.00 per NDX</span>
        </div>
      </div>
      <div class="cover-footer">
        <span>Prepared: {prepared}</span>
        <span>Prepared for hire review</span>
      </div>
    </div>
  </section>
  <main class="content">
    {body}
  </main>
</body>
</html>
"""
    HTML_PATH.write_text(html, encoding="utf-8")
    HTML(filename=str(HTML_PATH)).write_pdf(str(PDF_PATH))
    print(f"wrote {HTML_PATH.name}")
    print(f"wrote {PDF_PATH.name}")


if __name__ == "__main__":
    render()
