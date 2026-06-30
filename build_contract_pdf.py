#!/usr/bin/env python3
"""Render the Marcelina employment contract markdown into a styled PDF."""

from pathlib import Path
import re
import markdown
from weasyprint import HTML, CSS
from weasyprint.text.fonts import FontConfiguration


ROOT = Path(__file__).parent
MD_PATH = ROOT / "Marcelina_Mlynczak_Employment_Contract.md"
PDF_PATH = ROOT / "Marcelina_Mlynczak_Employment_Contract.pdf"


CSS_STYLES = """
@page {
    size: A4;
    margin: 22mm 20mm 22mm 20mm;

    @top-left {
        content: "Employment Agreement — Marcelina Młyńczak";
        font-family: "EB Garamond", "Garamond", "Times New Roman", serif;
        font-size: 9pt;
        color: #6b6357;
        font-style: italic;
        padding-top: 6mm;
    }

    @top-right {
        content: "Scry Labs B.V. · Deel NL";
        font-family: "EB Garamond", "Garamond", "Times New Roman", serif;
        font-size: 9pt;
        color: #6b6357;
        font-style: italic;
        padding-top: 6mm;
    }

    @bottom-center {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "EB Garamond", "Garamond", "Times New Roman", serif;
        font-size: 9pt;
        color: #6b6357;
        padding-bottom: 6mm;
    }

    @bottom-left {
        content: "Confidential";
        font-family: "EB Garamond", "Garamond", "Times New Roman", serif;
        font-size: 8pt;
        color: #a39a8b;
        font-style: italic;
        letter-spacing: 0.5pt;
        text-transform: uppercase;
        padding-bottom: 6mm;
    }

    @bottom-right {
        content: "v1.0 · 2026";
        font-family: "EB Garamond", "Garamond", "Times New Roman", serif;
        font-size: 8pt;
        color: #a39a8b;
        font-style: italic;
        padding-bottom: 6mm;
    }
}

@page :first {
    margin: 0;
    @top-left { content: none; }
    @top-right { content: none; }
    @bottom-center { content: none; }
    @bottom-left { content: none; }
    @bottom-right { content: none; }
}

html {
    font-family: "EB Garamond", "Garamond", "Times New Roman", serif;
    font-size: 11pt;
    line-height: 1.55;
    color: #1f1b16;
}

body {
    margin: 0;
    padding: 0;
    text-align: justify;
    hyphens: auto;
}

/* ------- Cover page ------- */
.cover {
    page: cover;
    background: linear-gradient(160deg, #1c2541 0%, #0b132b 55%, #050810 100%);
    color: #f5efe6;
    width: 210mm;
    height: 297mm;
    box-sizing: border-box;
    padding: 35mm 28mm 28mm 28mm;
    page-break-after: always;
    position: relative;
}

@page cover {
    margin: 0;
    @top-left { content: none; }
    @top-right { content: none; }
    @bottom-center { content: none; }
    @bottom-left { content: none; }
    @bottom-right { content: none; }
}

.cover::before {
    content: "";
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 4mm;
    background: linear-gradient(90deg, #c9a26b 0%, #e9d2a0 50%, #c9a26b 100%);
}

.cover::after {
    content: "";
    position: absolute;
    bottom: 0; left: 0; right: 0;
    height: 1mm;
    background: linear-gradient(90deg, #c9a26b 0%, #e9d2a0 50%, #c9a26b 100%);
}

.cover .crest {
    font-family: "EB Garamond", "Garamond", serif;
    font-size: 11pt;
    letter-spacing: 6pt;
    text-transform: uppercase;
    color: #c9a26b;
    margin-bottom: 6mm;
}

.cover .eyebrow {
    font-family: "EB Garamond", "Garamond", serif;
    font-size: 10pt;
    letter-spacing: 4pt;
    text-transform: uppercase;
    color: #c9a26b;
    margin-top: 36mm;
}

.cover h1 {
    font-family: "EB Garamond", "Garamond", serif;
    font-weight: 600;
    font-size: 44pt;
    line-height: 1.08;
    margin: 8mm 0 0 0;
    color: #f5efe6;
    letter-spacing: -0.5pt;
}

.cover h1 .sub {
    display: block;
    font-style: italic;
    font-weight: 400;
    font-size: 22pt;
    color: #e9d2a0;
    margin-top: 4mm;
    letter-spacing: 0;
}

.cover .rule {
    height: 0.5pt;
    background: #c9a26b;
    width: 50mm;
    margin: 14mm 0 12mm 0;
}

.cover .between {
    font-family: "EB Garamond", "Garamond", serif;
    font-style: italic;
    font-size: 12pt;
    color: #d8cdb8;
    margin-bottom: 6mm;
}

.cover .parties {
    margin-top: 4mm;
}

.cover .party {
    margin-bottom: 7mm;
}

.cover .party .label {
    font-size: 8.5pt;
    letter-spacing: 3pt;
    text-transform: uppercase;
    color: #c9a26b;
    margin-bottom: 1mm;
}

.cover .party .name {
    font-size: 18pt;
    font-weight: 600;
    color: #f5efe6;
}

.cover .party .meta {
    font-size: 10.5pt;
    font-style: italic;
    color: #cfc4ad;
    margin-top: 1mm;
}

.cover .meta-block {
    position: absolute;
    bottom: 24mm;
    left: 28mm;
    right: 28mm;
    display: flex;
    justify-content: space-between;
    font-size: 9.5pt;
    color: #cfc4ad;
    border-top: 0.4pt solid #c9a26b;
    padding-top: 5mm;
}

.cover .meta-block .item .k {
    font-size: 7.5pt;
    letter-spacing: 2.5pt;
    text-transform: uppercase;
    color: #c9a26b;
    display: block;
    margin-bottom: 1mm;
}

.cover .meta-block .item .v {
    font-size: 11pt;
    color: #f5efe6;
}

/* ------- Body styling ------- */
.content {
    page-break-before: always;
}

h1 {
    font-family: "EB Garamond", "Garamond", serif;
    font-weight: 600;
    font-size: 20pt;
    letter-spacing: 0;
    color: #1c2541;
    margin: 0 0 2mm 0;
    page-break-after: avoid;
}

h1 + h3 {
    font-family: "EB Garamond", "Garamond", serif;
    font-style: italic;
    font-weight: 400;
    font-size: 13pt;
    color: #6b6357;
    margin: 0 0 8mm 0;
    border-bottom: 0.5pt solid #c9a26b;
    padding-bottom: 4mm;
}

h2 {
    font-family: "EB Garamond", "Garamond", serif;
    font-weight: 600;
    font-size: 12pt;
    color: #1c2541;
    text-transform: uppercase;
    letter-spacing: 0.6pt;
    margin: 10mm 0 3.5mm 0;
    page-break-after: avoid;
    border-bottom: 0.4pt solid #d8cdb8;
    padding-bottom: 1.8mm;
    position: relative;
}

/* Subtle gold accent before each numbered section heading */
.content h2::first-letter {
    color: #8a6a3a;
}

h3 {
    font-family: "EB Garamond", "Garamond", serif;
    font-weight: 600;
    font-size: 11.5pt;
    color: #1c2541;
    margin: 5mm 0 2mm 0;
    page-break-after: avoid;
}

p {
    margin: 0 0 3mm 0;
    text-align: justify;
}

strong {
    color: #0b132b;
    font-weight: 600;
}

em {
    color: #4a3f33;
}

hr {
    border: none;
    height: 0.4pt;
    background: #d8cdb8;
    margin: 6mm 0;
}

/* Lists & sub-items */
ul, ol {
    margin: 0 0 3mm 6mm;
    padding: 0;
}

ul li, ol li {
    margin-bottom: 1.5mm;
}

/* Tables */
table {
    border-collapse: collapse;
    width: 100%;
    margin: 4mm 0 6mm 0;
    font-size: 10.5pt;
}

/* Allow long tables (like Schedule A) to break across pages, but keep header
   visible and prevent mid-row splits. */
thead { display: table-header-group; }
tr { page-break-inside: avoid; }

thead {
    background: #1c2541;
    color: #f5efe6;
}

thead th {
    text-align: left;
    padding: 2.5mm 3mm;
    font-weight: 600;
    font-size: 10pt;
    letter-spacing: 0.5pt;
    text-transform: uppercase;
}

tbody td {
    padding: 2.2mm 3mm;
    border-bottom: 0.3pt solid #e6dec9;
    vertical-align: top;
}

tbody tr:nth-child(even) td {
    background: #faf6ec;
}

tbody tr:last-child td {
    border-bottom: 0.6pt solid #c9a26b;
}

/* Page break helpers */
h2 {
    page-break-after: avoid;
}

h2 + p, h2 + ol, h2 + ul, h2 + table {
    page-break-before: avoid;
}

/* Avoid orphans in clauses */
p {
    orphans: 3;
    widows: 3;
}

/* Closing line styling */
.content blockquote {
    border-left: 2pt solid #c9a26b;
    margin: 4mm 0 4mm 4mm;
    padding: 1mm 0 1mm 4mm;
    color: #4a3f33;
    font-style: italic;
}

/* Party blocks at top of contract */
.party-block {
    margin: 4mm 0 5mm 0;
    padding: 3mm 4mm 3mm 5mm;
    border-left: 1.5pt solid #c9a26b;
    background: #faf6ec;
    page-break-inside: avoid;
}

.party-block .party-label {
    font-family: "EB Garamond", "Garamond", serif;
    font-size: 8.5pt;
    letter-spacing: 2.5pt;
    text-transform: uppercase;
    color: #8a6a3a;
    margin-bottom: 1.5mm;
    font-weight: 600;
}

.party-block .party-name {
    font-family: "EB Garamond", "Garamond", serif;
    font-size: 15pt;
    font-weight: 600;
    color: #1c2541;
    margin-bottom: 1.5mm;
    letter-spacing: -0.1pt;
}

.party-block .party-detail {
    font-size: 10.5pt;
    color: #3a3128;
    line-height: 1.45;
    margin-bottom: 0.3mm;
    text-align: left;
}

.party-block .party-detail em {
    color: #6b6357;
}

.party-block .party-address {
    margin-top: 1.5mm;
}

.party-block .party-address .addr-line {
    display: block;
    color: #3a3128;
}

/* Lettered sub-lists (a), (b), (c)... */
ol.alpha {
    list-style: none;
    counter-reset: alpha;
    margin: 2mm 0 4mm 4mm;
    padding: 0;
}

ol.alpha > li {
    counter-increment: alpha;
    position: relative;
    padding-left: 9mm;
    margin-bottom: 2mm;
    text-align: justify;
}

ol.alpha > li::before {
    content: "(" counter(alpha, lower-alpha) ")";
    position: absolute;
    left: 0;
    top: 0;
    font-weight: 600;
    color: #8a6a3a;
    width: 8mm;
}

ul.dash {
    list-style: none;
    margin: 2mm 0 2mm 0;
    padding: 0;
}

ul.dash > li {
    position: relative;
    padding-left: 5mm;
    margin-bottom: 1mm;
}

ul.dash > li::before {
    content: "—";
    position: absolute;
    left: 0;
    top: 0;
    color: #8a6a3a;
}

/* Signature blocks */
.signature-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6mm;
    margin: 6mm 0 4mm 0;
    page-break-inside: avoid;
}

.signature-grid .signature-block {
    flex: 1 1 50mm;
    min-width: 48mm;
}

.employee-sig-wrap {
    margin: 8mm 0 6mm 0;
    page-break-inside: avoid;
}

.employee-sig-wrap .signature-block {
    width: 100%;
    box-sizing: border-box;
}

.employee-sig-wrap .signature-block .sig-line {
    max-width: 110mm;
}

.employee-sig-wrap .closing-note {
    font-style: italic;
    color: #6b6357;
    font-size: 10pt;
    text-align: center;
    margin: 6mm auto 4mm auto;
    max-width: 130mm;
    line-height: 1.5;
    page-break-inside: avoid;
}

.employee-sig-wrap .closing-note::before,
.employee-sig-wrap .closing-note::after {
    content: "✦";
    color: #c9a26b;
    font-style: normal;
    display: block;
    font-size: 11pt;
    margin: 2mm 0;
    letter-spacing: 4pt;
}

.signature-block {
    border-top: 1.5pt solid #c9a26b;
    border-bottom: 0.4pt solid #d8cdb8;
    padding: 4mm 4mm 5mm 4mm;
    background: #fcfaf3;
    margin-bottom: 6mm;
    page-break-inside: avoid;
    text-align: left;
}

.signature-block .sig-role {
    font-family: "EB Garamond", serif;
    font-size: 10.5pt;
    font-weight: 600;
    color: #1c2541;
    margin-bottom: 5mm;
    letter-spacing: 0.1pt;
    hyphens: none;
    line-height: 1.4;
    text-align: left;
}

.signature-block .sig-role .muted {
    display: block;
    margin-top: 0.5mm;
    font-weight: 400;
    font-style: italic;
    color: #6b6357;
    font-size: 9.5pt;
    letter-spacing: 0.5pt;
    text-transform: none;
}

.signature-block .sig-line {
    display: flex;
    align-items: baseline;
    margin-bottom: 3mm;
    font-size: 10.5pt;
}

.signature-block .sig-key {
    flex: 0 0 26mm;
    font-size: 8.5pt;
    letter-spacing: 0.8pt;
    text-transform: uppercase;
    color: #8a6a3a;
    font-weight: 600;
    white-space: nowrap;
}

.signature-block .sig-val {
    flex: 1;
    border-bottom: 0.5pt solid #1c2541;
    min-height: 6mm;
    padding: 0 1mm 1mm 1mm;
    color: #1c2541;
    font-weight: 600;
}

.signature-block.employee-sig {
    margin-top: 6mm;
    background: linear-gradient(180deg, #f7f0dd 0%, #fcfaf3 100%);
    border-top: 1.5pt solid #1c2541;
}

/* Schedule A wrapper */
.schedule {
    page-break-before: always;
    page-break-inside: auto;
}

.schedule h2 {
    color: #c9a26b;
    border-bottom-color: #c9a26b;
    margin-top: 4mm;
    page-break-after: avoid;
}

.schedule table {
    margin-top: 4mm;
    font-size: 10.5pt;
    page-break-inside: auto;
}

.schedule table tr {
    page-break-inside: avoid;
}

.schedule table th {
    background: #1c2541;
    color: #e9d2a0;
}

.schedule table td:first-child {
    width: 38%;
    font-weight: 600;
    color: #1c2541;
}
"""


COVER_TEMPLATE = """
<section class="cover">
    <div class="crest">Scry Labs · Deel</div>

    <div class="eyebrow">Employment Agreement</div>
    <h1>Marcelina<br/>Młyńczak
        <span class="sub">Marketing Executive · Lead (IC4)</span>
    </h1>

    <div class="rule"></div>

    <div class="between">By and between the undersigned parties:</div>

    <div class="parties">
        <div class="party">
            <div class="label">Client Company</div>
            <div class="name">Scry Labs B.V.</div>
            <div class="meta">A Dutch private limited company · 's-Gravenhage (The Hague), the Netherlands</div>
        </div>


        <div class="party">
            <div class="label">Employee</div>
            <div class="name">Ms. Marcelina Młyńczak</div>
            <div class="meta">Marketing Executive · marcelina17170@gmail.com</div>
        </div>
    </div>

    <div class="meta-block">
        <div class="item">
            <span class="k">Effective</span>
            <span class="v">1 June 2026</span>
        </div>
        <div class="item">
            <span class="k">Term</span>
            <span class="v">Indefinite</span>
        </div>
        <div class="item">
            <span class="k">Governing Law</span>
            <span class="v">The Netherlands</span>
        </div>
        <div class="item">
            <span class="k">Compensation</span>
            <span class="v">€48,000 / yr + 8% holiday</span>
        </div>
    </div>
</section>
"""


def build_html(md_text: str) -> str:
    html_body = markdown.markdown(
        md_text,
        extensions=["tables", "sane_lists", "attr_list", "md_in_html"],
    )

    # Tidy: ensure paragraphs with bold dot prefixes break cleanly
    html_body = re.sub(r"<br />\s*", "<br/>", html_body)

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Employment Agreement — Marcelina Młyńczak</title>
</head>
<body>
{COVER_TEMPLATE}
<section class="content">
{html_body}
</section>
</body>
</html>
"""


def main() -> None:
    md_text = MD_PATH.read_text(encoding="utf-8")
    html_str = build_html(md_text)

    debug_html = ROOT / "Marcelina_Mlynczak_Employment_Contract.html"
    debug_html.write_text(html_str, encoding="utf-8")

    font_config = FontConfiguration()
    HTML(string=html_str, base_url=str(ROOT)).write_pdf(
        target=str(PDF_PATH),
        stylesheets=[CSS(string=CSS_STYLES, font_config=font_config)],
        font_config=font_config,
    )
    print(f"Wrote {PDF_PATH}")


if __name__ == "__main__":
    main()
