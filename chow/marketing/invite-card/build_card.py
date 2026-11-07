"""Build a little two-sided 5 x 3 in invite card for the Chow web app.

Writes public/chow-invite-card.pdf: two 360 x 216 pt landscape pages, front
("Come hungry. Leave with friends." beside Simmer hosting a set dinner table)
then back (how it works, an Invited by line, QR code + full link to the live
app), with embedded Georgia and Segoe UI text. Requires reportlab and Pillow.
"""

from pathlib import Path

from PIL import Image, ImageDraw
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

APP_URL = "https://chow-together-v9.chirpysnow3.chatgpt.site/"

ROOT = Path(__file__).resolve().parent
MASCOT_PATH = ROOT / "assets" / "simmer.png"
OUT_PATH = ROOT.parents[1] / "public" / "chow-invite-card.pdf"
FONT_DIR = Path("C:/Windows/Fonts")

# Brand
SKY = HexColor("#D6EAF8")
SKY_LIGHT = HexColor("#E7F2FB")
SKY_DEEP = HexColor("#B3D2EC")
PALE_SKY = HexColor("#F1F7FC")
NAVY = HexColor("#1F3A5C")
NAVY_SOFT = HexColor("#4A6283")
BLUSH = HexColor("#F7C7C2")
BLUSH_DEEP = HexColor("#EE9F9A")
WHITE = HexColor("#FFFFFF")

SANS, SANS_SEMI, SANS_BOLD = "SegoeUI", "SegoeUI-Semibold", "SegoeUI-Bold"
SERIF_BOLD, SERIF_ITALIC = "Georgia-Bold", "Georgia-Italic"
CAP = 0.7  # Segoe UI and Georgia cap height as a fraction of font size

# Layout (points; 72 pt = 1 in)
W, H = 360, 216
MARGIN = 18                 # minimum text inset from every edge
COL_X = 24                  # left edge of the text column on both sides
QR_SIZE = 100               # 1.39 in, includes the 4-module quiet zone
TILE_PAD = 4                # extra white around the quiet zone
PANEL_PAD = 6
TILE = QR_SIZE + 2 * TILE_PAD
PANEL_W = TILE + 2 * PANEL_PAD


def register_fonts():
    for name, filename in (
        (SANS, "segoeui.ttf"),
        (SANS_SEMI, "seguisb.ttf"),
        (SANS_BOLD, "segoeuib.ttf"),
        (SERIF_BOLD, "georgiab.ttf"),
        (SERIF_ITALIC, "georgiai.ttf"),
    ):
        pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / filename)))


def load_mascot():
    """Return the Simmer mascot cropped to its visible pixels."""
    img = Image.open(MASCOT_PATH).convert("RGBA")
    if img.getchannel("A").getextrema()[0] == 255:
        # Fallback for an opaque export: clear background connected to the corners.
        w, h = img.size
        for corner in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
            ImageDraw.floodfill(img, corner, (255, 255, 255, 0), thresh=24)
    bbox = img.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    return img.crop(bbox) if bbox else img


def draw_qr(c, x, y, size):
    """Draw the app QR as one filled path (no seams between modules).

    Returns the width of the code itself, excluding the quiet zone.
    """
    widget = QrCodeWidget(
        APP_URL, barLevel="M", barBorder=4, barWidth=size, barHeight=size
    )
    modules = [s for s in widget.draw().contents if s.fillColor is not None]
    path = c.beginPath()
    for m in modules:
        path.rect(x + m.x, y + m.y, m.width, m.height)
    c.setFillColor(NAVY)
    c.drawPath(path, stroke=0, fill=1)
    return max(m.x + m.width for m in modules) - min(m.x for m in modules)


def fit_size(text, font, size, max_width, char_space=0.0):
    def width(s):
        return pdfmetrics.stringWidth(text, font, s) + char_space * (len(text) - 1)

    while size > 5 and width(size) > max_width:
        size -= 0.25
    return size


def draw_text(c, x, y, text, font, size, color, char_space=0.0):
    t = c.beginText(x, y)
    t.setFont(font, size)
    t.setFillColor(color)
    t.setCharSpace(char_space)
    t.textOut(text)
    c.drawText(t)


def draw_steam(c, x, y, h, color, width):
    """A small S-shaped wisp of steam rising h points from (x, y)."""
    a = 0.28 * h
    path = c.beginPath()
    path.moveTo(x, y)
    path.curveTo(x + a, y + 0.17 * h, x + a, y + 0.33 * h, x, y + 0.5 * h)
    path.curveTo(x - a, y + 0.67 * h, x - a, y + 0.83 * h, x, y + h)
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.setLineCap(1)
    c.drawPath(path, stroke=1, fill=0)


def draw_wordmark(c, x, y, size):
    """'Chow' in Georgia Bold with two wisps of steam off the 'o'. Returns its width."""
    draw_text(c, x, y, "Chow", SERIF_BOLD, size, NAVY)
    o_x = x + pdfmetrics.stringWidth("Ch", SERIF_BOLD, size)
    o_w = pdfmetrics.stringWidth("o", SERIF_BOLD, size)
    for fx, rise in ((0.22, 0.0), (0.78, 0.08)):
        draw_steam(
            c, o_x + fx * o_w, y + (0.62 + rise) * size, 0.34 * size, BLUSH_DEEP, 0.065 * size
        )
    return pdfmetrics.stringWidth("Chow", SERIF_BOLD, size)


def draw_bubble(c, x, y, w, h, tail_x, color):
    """A pill-shaped speech bubble whose tail drops from tail_x."""
    c.setFillColor(color)
    c.roundRect(x, y, w, h, h / 2, stroke=0, fill=1)
    tail = c.beginPath()
    tail.moveTo(tail_x - 4, y + 1)
    tail.lineTo(tail_x + 4, y + 1)
    tail.lineTo(tail_x - 1, y - 6)
    tail.close()
    c.drawPath(tail, stroke=0, fill=1)


def draw_plate(c, cx, cy, rx, ry):
    """A plate seen across the table: a blush rim around a white well."""
    c.setFillColor(BLUSH)
    c.ellipse(cx - rx, cy - ry, cx + rx, cy + ry, stroke=0, fill=1)
    c.setFillColor(WHITE)
    c.ellipse(cx - 0.68 * rx, cy - 0.62 * ry, cx + 0.68 * rx, cy + 0.62 * ry, stroke=0, fill=1)


def wrap_runin(head, body, size, max_width):
    """Wrap a semibold run-in head and its body into lines of (word, font, colour)."""
    words = [(w, SANS_SEMI, NAVY) for w in head.split()]
    words += [(w, SANS, NAVY_SOFT) for w in body.split()]
    space = pdfmetrics.stringWidth(" ", SANS, size)
    lines, line, width = [], [], 0.0
    for word in words:
        ww = pdfmetrics.stringWidth(word[0], word[1], size)
        if line and width + space + ww > max_width:
            lines.append(line)
            line, width = [], 0.0
        width += (space if line else 0.0) + ww
        line.append(word)
    lines.append(line)
    return lines


def draw_words(c, x, y, words, size):
    space = pdfmetrics.stringWidth(" ", SANS, size)
    for word, font, color in words:
        draw_text(c, x, y, word, font, size, color)
        x += pdfmetrics.stringWidth(word, font, size) + space


def draw_heart(c, cx, cy, size, color):
    """A small filled heart about `size` wide, centred on (cx, cy)."""
    def p(dx, dy):
        return cx + dx * size, cy + dy * size

    path = c.beginPath()
    path.moveTo(*p(0, -0.5))
    path.curveTo(*p(-0.2, -0.3), *p(-0.5, -0.1), *p(-0.5, 0.12))
    path.curveTo(*p(-0.5, 0.32), *p(-0.38, 0.45), *p(-0.25, 0.45))
    path.curveTo(*p(-0.1, 0.45), *p(0, 0.35), *p(0, 0.25))
    path.curveTo(*p(0, 0.35), *p(0.1, 0.45), *p(0.25, 0.45))
    path.curveTo(*p(0.38, 0.45), *p(0.5, 0.32), *p(0.5, 0.12))
    path.curveTo(*p(0.5, -0.1), *p(0.2, -0.3), *p(0, -0.5))
    path.close()
    c.setFillColor(color)
    c.drawPath(path, stroke=0, fill=1)


def draw_front(c, mascot):
    """Front: the invitation, with Simmer hosting a table that has a seat saved for you."""
    c.setFillColor(SKY)
    c.rect(0, 0, W, H, stroke=0, fill=1)

    # Right: Simmer on a round table set for friends; the nearest plate is yours
    cx, ty = 276, 49            # centre of the tabletop
    rx, ry = 64, 14
    m_h = 108
    m_w = m_h * mascot.width / mascot.height
    m_x, m_y = cx - m_w / 2, ty - 0.03 * m_h   # feet and shadow land on the tabletop

    c.setFillColor(SKY_LIGHT)
    c.circle(cx, m_y + 0.45 * m_h, 0.52 * m_h, stroke=0, fill=1)
    c.setFillColor(SKY_DEEP)
    c.ellipse(cx - rx, ty - ry - 4.5, cx + rx, ty + ry - 4.5, stroke=0, fill=1)
    c.setFillColor(WHITE)
    c.ellipse(cx - rx, ty - ry, cx + rx, ty + ry, stroke=0, fill=1)
    for px in (cx - 50, cx + 50):
        draw_plate(c, px, ty + 1.5, 10, 3)
    draw_plate(c, cx, ty - 8.5, 12, 3.3)
    c.drawImage(ImageReader(mascot), m_x, m_y, m_w, m_h, mask="auto")

    # Speech bubble, its tail dropping between Simmer's wisps of steam
    bubble, bs, bh, bpad = "Saved you a seat!", 8.5, 19, 9
    bw = pdfmetrics.stringWidth(bubble, SANS_SEMI, bs) + 2 * bpad
    bx, by = cx - 8 - bw / 2, m_y + m_h + 9
    draw_bubble(c, bx, by, bw, bh, cx + 1, WHITE)
    draw_text(c, bx + bpad, by + (bh - CAP * bs) / 2, bubble, SANS_SEMI, bs, NAVY)
    draw_heart(c, bx + bw + 9, by + bh - 2, 7, BLUSH_DEEP)
    draw_heart(c, bx + bw + 17, by + 5, 5, BLUSH_DEEP)

    # Left: wordmark, headline, the idea in a sentence, and a nudge to turn over
    col_w = 200 - COL_X
    ws = 17
    wm_y = H - MARGIN - CAP * ws - 4
    dot_x = COL_X + draw_wordmark(c, COL_X, wm_y, ws) + 7
    c.setFillColor(BLUSH_DEEP)
    c.circle(dot_x, wm_y + 2.6, 1.5, stroke=0, fill=1)
    draw_text(c, dot_x + 7, wm_y, "you\u2019re invited", SERIF_ITALIC, 10.5, NAVY_SOFT)

    head = ("Come hungry.", "Leave with", "friends.")
    hs = min(fit_size(line, SERIF_BOLD, 26, col_w) for line in head)
    lead = 1.1 * hs
    sub = "Find a private dinner group, take turns cooking and share home-cooked dinners."
    ss = 9.5
    while ss > 8.5 and len(simpleSplit(sub, SANS, ss, col_w)) > 2:
        ss -= 0.25
    sub_lines = simpleSplit(sub, SANS, ss, col_w)
    sub_lead = 1.38 * ss
    cta, ps, pill_h = "Flip over to join  \u2192", 8, 18
    pill_w = pdfmetrics.stringWidth(cta, SANS_SEMI, ps) + 22
    pill_y = MARGIN + 2

    # Headline and sentence centred between the wordmark and the pill
    gap = 14
    block = CAP * hs + 2 * lead + gap + CAP * ss + (len(sub_lines) - 1) * sub_lead
    y = (wm_y + pill_y + pill_h + block) / 2 - CAP * hs
    for i, line in enumerate(head):
        base = y - i * lead
        if i == len(head) - 1:
            # A hand-drawn blush swash under "friends"
            fw = pdfmetrics.stringWidth("friends", SERIF_BOLD, hs)
            swash = c.beginPath()
            swash.moveTo(COL_X + 1, base - 4)
            swash.curveTo(
                COL_X + 0.35 * fw, base - 7, COL_X + 0.7 * fw, base - 6.5, COL_X + fw, base - 3
            )
            c.setStrokeColor(BLUSH_DEEP)
            c.setLineWidth(2.4)
            c.setLineCap(1)
            c.drawPath(swash, stroke=1, fill=0)
        draw_text(c, COL_X, base, line, SERIF_BOLD, hs, NAVY)

    y = base - gap - CAP * ss
    for line in sub_lines:
        draw_text(c, COL_X, y, line, SANS, ss, NAVY_SOFT)
        y -= sub_lead

    c.setFillColor(NAVY)
    c.roundRect(COL_X, pill_y, pill_w, pill_h, pill_h / 2, stroke=0, fill=1)
    draw_text(c, COL_X + 11, pill_y + (pill_h - CAP * ps) / 2, cta, SANS_SEMI, ps, WHITE)

    return hs, ss


def draw_back(c):
    """Back: how it works, an Invited by line, the QR panel and the full URL."""
    c.setFillColor(PALE_SKY)
    c.rect(0, 0, W, H, stroke=0, fill=1)
    top = H - 16

    # Full URL on a sky pill along the bottom
    bar_x, bar_y, bar_h = 16, 16, 20
    bar_w = W - 2 * bar_x
    label = "Or visit  "
    fs = 8.5
    while fs > 7 and (
        pdfmetrics.stringWidth(label, SANS, fs)
        + pdfmetrics.stringWidth(APP_URL, SANS_SEMI, fs)
    ) > bar_w - 28:
        fs -= 0.25
    lw = pdfmetrics.stringWidth(label, SANS, fs)
    uw = pdfmetrics.stringWidth(APP_URL, SANS_SEMI, fs)
    fx = (W - lw - uw) / 2
    fy = bar_y + (bar_h - CAP * fs) / 2
    c.setFillColor(SKY)
    c.roundRect(bar_x, bar_y, bar_w, bar_h, bar_h / 2, stroke=0, fill=1)
    draw_text(c, fx, fy, label, SANS, fs, NAVY_SOFT)
    draw_text(c, fx + lw, fy, APP_URL, SANS_SEMI, fs, NAVY)
    c.linkURL(APP_URL, (bar_x, bar_y, bar_x + bar_w, bar_y + bar_h), relative=0, thickness=0)

    # QR panel (right): a white tile on sky, captioned underneath
    panel_x = W - 16 - PANEL_W
    tile_x = panel_x + PANEL_PAD
    tile_y = top - PANEL_PAD - TILE
    panel_cx = panel_x + PANEL_W / 2
    caption = "Scan to find your table"
    cs = fit_size(caption, SANS_SEMI, 9.5, TILE)
    caption_y = tile_y - 8 - CAP * cs
    note_y = caption_y - 11.5
    panel_y = note_y - 8

    c.setFillColor(SKY)
    c.roundRect(panel_x, panel_y, PANEL_W, top - panel_y, 12, stroke=0, fill=1)
    c.setFillColor(WHITE)
    c.roundRect(tile_x, tile_y, TILE, TILE, 7, stroke=0, fill=1)
    code_w = draw_qr(c, tile_x + TILE_PAD, tile_y + TILE_PAD, QR_SIZE)

    c.setFillColor(NAVY)
    c.setFont(SANS_SEMI, cs)
    c.drawCentredString(panel_cx, caption_y, caption)
    c.setFillColor(NAVY_SOFT)
    c.setFont(SANS, 8)
    c.drawCentredString(panel_cx, note_y, "Opens in your browser")
    c.linkURL(APP_URL, (panel_x, panel_y, panel_x + PANEL_W, top), relative=0, thickness=0)

    # Heading (left)
    col_r = panel_x - 14
    es = 7
    eyebrow_y = H - MARGIN - CAP * es
    draw_text(c, COL_X, eyebrow_y, "HOW CHOW WORKS", SANS_SEMI, es, NAVY_SOFT, char_space=1.4)
    head = "A recipe for new friends"
    hs = fit_size(head, SERIF_BOLD, 16, col_r - COL_X)
    head_y = eyebrow_y - 7.5 - CAP * hs
    draw_text(c, COL_X, head_y, head, SERIF_BOLD, hs, NAVY)

    # Invited by line, on the same baseline as the note under the QR
    invited_y, il, ils = note_y, "Invited by", 10.5
    draw_text(c, COL_X, invited_y, il, SERIF_ITALIC, ils, NAVY)
    line_x = COL_X + pdfmetrics.stringWidth(il, SERIF_ITALIC, ils) + 6
    c.setStrokeColor(NAVY_SOFT)
    c.setLineWidth(0.75)
    c.setLineCap(1)
    c.line(line_x, invited_y - 1.5, col_r - 13, invited_y - 1.5)
    draw_heart(c, col_r - 4, invited_y + 2.5, 7, BLUSH_DEEP)

    # Three numbered steps with run-in heads, spread between heading and Invited by
    steps = (
        ("Find your people.", "Discover private dinner groups and request to join."),
        ("Take turns cooking.", "By the group’s rule, one turn can cover a week’s dinners."),
        ("Share the table.", "Eat together or pick up, and get to know each other."),
    )
    num_r = 7
    text_x = COL_X + 2 * num_r + 7
    ss = 9
    wrapped = [wrap_runin(hd, body, ss, col_r - text_x) for hd, body in steps]
    while ss > 8.5 and any(len(lines) > 2 for lines in wrapped):
        ss -= 0.25
        wrapped = [wrap_runin(hd, body, ss, col_r - text_x) for hd, body in steps]
    lead = 1.33 * ss
    heights = [CAP * ss + (len(lines) - 1) * lead for lines in wrapped]
    area_top = head_y - 14
    area_bottom = invited_y + CAP * ils + 16
    room = area_top - area_bottom - sum(heights)
    gap = max(6, min(12, room / (len(steps) - 1)))
    y = area_top - max(0, room - gap * (len(steps) - 1)) / 2
    for n, (lines, h) in enumerate(zip(wrapped, heights), start=1):
        base = y - CAP * ss
        mid = base + CAP * ss / 2
        c.setFillColor(BLUSH)
        c.circle(COL_X + num_r, mid, num_r, stroke=0, fill=1)
        c.setFillColor(NAVY)
        c.setFont(SANS_BOLD, 8)
        c.drawCentredString(COL_X + num_r, mid - CAP * 8 / 2, str(n))
        for j, line in enumerate(lines):
            draw_words(c, text_x, base - j * lead, line, ss)
        y -= h + gap

    return code_w, fs, ss


def build():
    register_fonts()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)

    c = canvas.Canvas(str(OUT_PATH), pagesize=(W, H))
    c.setTitle("Join Chow")
    c.setAuthor("Chow")
    c.setSubject("Two-sided invite card for the Chow web app")

    hs, sub_s = draw_front(c, load_mascot())
    c.showPage()
    code_w, fs, step_s = draw_back(c)
    c.showPage()
    c.save()

    print(f"Wrote {OUT_PATH} (2 pages, front then back, {W / 72:g} x {H / 72:g} in)")
    print(
        f"QR: {QR_SIZE / 72:.2f} in incl. quiet zone, code {code_w / 72:.2f} in, "
        f"encodes {APP_URL}"
    )
    print(
        f"Type: headline {hs:g} pt, front body {sub_s:g} pt, "
        f"steps {step_s:g} pt, URL {fs:g} pt"
    )


if __name__ == "__main__":
    build()
