"""Finds financial tables on a PDF page from the positions of its words."""
import re
from dataclasses import dataclass, field
from itertools import combinations

import fitz

MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
_MONTH = rf"(?P<month>{'|'.join(MONTHS)})[a-z]*\.?"
_YEAR = r"(?P<year>20\d\d|(?<=['’\-/ ])\d\d)"
# What a column heading may say. Stacked headings, such as 1Q above FY27, are matched a line at a time.
HEADINGS = [re.compile(p, re.I) for p in (
    rf"(?:Q(?P<quarter>[1-4])|(?P<quarter2>[1-4])Q)[-\s,]*(?P<fiscal>FY)?[-\s'’]*(?P<year>20\d\d|\d\d)?",
    rf"(?P<fiscal>FY)[-\s'’]*(?P<year>20\d\d|\d\d)",
    rf"\d{{1,2}}(?:st|nd|rd|th)?[-\s]*{_MONTH}[-\s,'’]*{_YEAR}",
    rf"{_MONTH}\s*(?:\d{{1,2}},?)?[-\s,'’]*{_YEAR}?",
    r"\d{1,2}[./-](?P<month_number>0?[1-9]|1[0-2])[./-](?P<year>20\d\d|\d\d)",
    r"(?P<year>20\d\d)",
    r"(?P<change>%?\s*(?:change|chg\.?|variance)|(?:%\s*)?(?:Y[-\s]?o[-\s]?Y|Q[-\s]?o[-\s]?Q)(?:\s*(?:change|chg\.?|%))?)",
)]
LEAD_IN = re.compile(r"^(?:(?:for|the|as|at|of|on|and|fiscal|years?|quarters?|(?:three|six|nine|twelve)?\s*months?|ended|ending)\s+)+", re.I)
SPAN = re.compile(r"(?P<quarter>quarter|three\s+months|3\s*months)|(?P<half>half[\s-]year|six\s+months|6\s*months)|(?P<nine>nine\s+months|9\s*months)|(?P<year>year|twelve\s+months|12\s*months)", re.I)
SPAN_NAMES = {"quarter": "Quarter", "half": "6M", "nine": "9M", "year": "Year"}

VALUE = re.compile(r"\(?[-–—]?[$€£₹]?\(?[-–—]?\d[\d,]*(?:\.\d*)?\)?%?\)?(?:bps?\)?)?|[-–—]|n/?[am]", re.I)
FRAGMENT = re.compile(r"[\d.,()$€£₹%\-–—]+|\(?bps?\)?|n/?[am]", re.I)
NUMBERING = re.compile(r"^(?:\d{1,2}\.|\(?(?:[ivx]{1,4}|[a-z])\))\s*(?=[A-Za-z(])")
NOT_A_TITLE = re.compile(r"@|\b[CG]IN\b|www\.|^\W*[•*]|[₹$]\s?\d|\d%|[a-z]\.$|^(?:(?:for|the|as|asat|at|quarter|year|months?|ended|particulars|sr\.?|no\.?)\s*)+$", re.I)
UNITS = re.compile(r"\(?\b(?:amounts |dollars |rupees )?(?:₹ |\$ )?in (?:\w+ )?(?:millions?|thousands?|billions?|crores?|lakhs?)\b[^)\n]{0,80}\)?|\((?:₹|~|`|Rs\.?|INR)\s*(?:crores?|lakhs?|millions?)\)", re.I)


@dataclass
class Table:
    title: str
    units: str
    columns: list[str]
    rows: list[tuple[str, list[str]]]
    box: fitz.Rect
    lines: list[fitz.Rect] = field(default_factory=list)  # the page lines used, so they are not indexed again as prose


@dataclass
class Cell:
    """Words printed close together."""
    text: str
    box: fitz.Rect
    middle: float


def _middle(word: tuple) -> float:
    return (word[0] + word[2]) / 2


def _lines(page: fitz.Page) -> list[list[tuple]]:
    """Words grouped into visual lines, left to right."""
    lines: list[list[tuple]] = []
    for word in sorted(page.get_text("words"), key=lambda w: (w[1] + w[3], w[0])):
        if lines and abs(sum(lines[-1][0][1:4:2]) - word[1] - word[3]) < 6:
            lines[-1].append(word)
        else:
            lines.append([word])
    return [sorted(line) for line in lines]


def _cells(words: list[tuple], numbers: bool = False) -> list[Cell]:
    """Join neighbouring words. In `numbers`, signs printed apart are joined back on too: "$ 1,204" and "(35 )"."""
    groups: list[list[tuple]] = []
    for word in words:
        if groups:
            last = groups[-1][-1]
            near = word[0] - last[2] < 0.6 * (word[3] - word[1])
            apart = numbers and (last[4] in ("$", "€", "£", "₹", "(", "$(") or word[4] in (")", "%", ")%"))
            if near and not (numbers and last[4] in "-–—") or apart:
                groups[-1].append(word)
                continue
        groups.append([word])
    cells = []
    for group in groups:
        box = fitz.Rect(group[0][:4])
        for word in group[1:]:
            box |= fitz.Rect(word[:4])
        digits = [w for w in group if re.search(r"\d", w[4])] or group
        cells.append(Cell(("" if numbers else " ").join(w[4] for w in group), box, (digits[0][0] + digits[-1][2]) / 2))
    return cells


def _text(line: list[tuple]) -> str:
    """A line's words, undoing headings set as "R E V E N U E"."""
    if len(line) > 5 and sum(len(w[4]) == 1 for w in line) > 0.8 * len(line):
        gaps = [b[0] - a[2] for a, b in zip(line, line[1:])]
        wide = 1.6 * sorted(gaps)[len(gaps) // 2]
        return line[0][4] + "".join((" " if gap > wide else "") + w[4] for gap, w in zip(gaps, line[1:]))
    return " ".join(w[4] for w in line)


def _heading(text: str) -> dict | None:
    """The parts of a period named by one heading cell."""
    text = LEAD_IN.sub("", re.sub(r"\s*-\s*", "-", text.strip("(), *"))).strip(" ,")
    for pattern in HEADINGS:
        if match := pattern.fullmatch(text):
            parts = {k: v for k, v in match.groupdict().items() if v}
            if "quarter2" in parts:
                parts["quarter"] = parts.pop("quarter2")
            if "month_number" in parts:
                parts["month"] = MONTHS[int(parts.pop("month_number")) - 1]
            return parts
    return None


def _heading_cells(line: list[tuple]) -> list[tuple[Cell, dict]]:
    """The period headings on a line. Only the row-label column, on the left, may say anything else."""
    cells = [(cell, _heading(cell.text)) for cell in _cells(line)]
    first = next((i for i, (_, parts) in enumerate(cells) if parts), None)
    if first is None or any(parts is None for _, parts in cells[first:]):
        return []
    return cells[first:]


def _spans(line: list[tuple], middles: list[float]) -> list[dict]:
    """Which "Quarter ended" or "Year ended" heading sits over each column, or [] when that is not certain."""
    found = [(c, m) for c in _cells(line) if (m := SPAN.search(c.text)) and len(c.text.split()) <= 8 and c.middle > middles[0] - (middles[1] - middles[0])]
    if not found or len(found) > len(middles):
        return []
    # A heading is centred over its columns, so choose the split whose centres fit best.
    def misfit(cuts):
        edges = [0, *cuts, len(middles)]
        return max(abs(c.middle - (middles[a] + middles[b - 1]) / 2) for (c, _), a, b in zip(found, edges, edges[1:]))
    options = sorted(combinations(range(1, len(middles)), len(found) - 1), key=misfit)
    if misfit(options[0]) > 0.5 * min(b - a for a, b in zip(middles, middles[1:])):
        return []
    edges = [0, *options[0], len(middles)]
    spans = []
    for (cell, match), a, b in zip(found, edges, edges[1:]):
        month = re.search(rf"\b({'|'.join(MONTHS)})", cell.text, re.I)
        spans += [{"span": SPAN_NAMES[match.lastgroup], **({"month": month[1]} if month else {})}] * (b - a)
    return spans


def _name(parts: dict) -> str | None:
    """One short, consistent name for a period, such as "Q1 2026" or "Year to Mar 2026"."""
    if "change" in parts:
        kind = re.sub(r"[^a-z]", "", parts["change"].lower())
        return "YoY change" if "yoy" in kind else "QoQ change" if "qoq" in kind else "Change"
    if "year" not in parts:
        return None
    year = parts["year"] if len(parts["year"]) == 4 else f"20{parts['year']}"
    if "quarter" in parts:
        return f"Q{parts['quarter']} {'FY' if 'fiscal' in parts else ''}{year}"
    month = f"{parts['month'][:3].title()} " if "month" in parts else ""
    return f"{parts['span']} to {month}{year}" if "span" in parts else f"{month}{year}"


def _header(lines: list[list[tuple]], start: int) -> tuple[list[str], list[float], int] | None:
    """Column names, their middles and the number of lines used, if a table header starts here."""
    columns: list[tuple[float, dict]] = []
    used = 0
    for line in lines[start:start + 3]:
        cells = _heading_cells(line)
        if not cells or (not used and len(cells) < 2):
            break
        if used:
            space = min((b[0] - a[0] for a, b in zip(columns, columns[1:])), default=0)
            for cell, parts in cells:
                near = min(columns, key=lambda c: abs(c[0] - cell.middle))
                if abs(near[0] - cell.middle) < space / 2:
                    if set(parts) & set(near[1]) - {"change"}:
                        return None if used == 1 else _finish(lines, start, columns, used)
                    near[1].update(parts)
                else:
                    columns.append((cell.middle, dict(parts)))
        else:
            columns = [(cell.middle, dict(parts)) for cell, parts in cells]
        columns.sort(key=lambda c: c[0])
        used += 1
    return _finish(lines, start, columns, used) if used else None


def _finish(lines, start, columns, used):
    middles = [middle for middle, _ in columns]
    parts = [p for _, p in columns]
    # The same date in several years is simply that year: "September 27, 2025" and "September 28, 2024".
    periods = [p for p in parts if "change" not in p]
    yearly = len({p.get("year") for p in periods}) == len(periods) and len({p.get("month") for p in periods}) == 1
    period_middles = [m for m, p in columns if "change" not in p]
    spans = next((s for line in reversed(lines[max(0, start - 3):start]) if len(period_middles) > 1 and (s := _spans(line, period_middles))), [])
    if yearly and {s["span"] for s in spans} <= {"Year"}:
        for p in periods:
            p.pop("month", None)
    else:
        for p, span in zip(periods, spans):
            p.update({**span, **p})
    names = [_name(p) for p in parts]
    # Two columns with one name cannot be told apart, and guessing would misreport figures.
    if None in names or len(set(names)) < len(names) or len(periods) < 2:
        return None
    return names, middles, used


def _row(line: list[tuple], middles: list[float]) -> tuple[str, list[str]] | None:
    """A label and one value per column, "" where the page leaves a gap."""
    space = min(b - a for a, b in zip(middles, middles[1:]))
    split = len(line)
    while split and FRAGMENT.fullmatch(line[split - 1][4]) and _middle(line[split - 1]) > middles[0] - 0.6 * space:
        split -= 1
    label = _text(line[:split])
    # A figure under a column that did not read as one, such as "1192.60\\", makes the whole scanned row unreliable.
    if any(re.search(r"\d", w[4]) and _middle(w) > middles[0] - 0.4 * space for w in line[:split]):
        return None
    values = [""] * len(middles)
    for cell in _cells(line[split:], numbers=True):
        column = min(range(len(middles)), key=lambda i: abs(middles[i] - cell.middle))
        if not VALUE.fullmatch(cell.text) or values[column] or abs(middles[column] - cell.middle) > 0.6 * space:
            return None
        values[column] = cell.text
    decimals = {len(v.group(1)) for value in values if (v := re.search(r"\.(\d+)", value))}
    if len(decimals) > 1 and max(decimals) > 2:  # "(53.23)" scanned as "153.231"
        return None
    if sum(map(bool, values)) < 2 or not re.search(r"[A-Za-z]{2}", label):
        return None
    return label, values


def page_subject(page: fitz.Page) -> str:
    """The heading in capitals at the top of a page, such as the business its results are about."""
    return next((t for t in map(_text, _lines(page)[:12]) if t.isupper() and 2 <= len(t.split()) <= 16 and not NOT_A_TITLE.search(t)), "")


def find_tables(page: fitz.Page, subject: str = "") -> list[Table]:
    """Tables are a header naming periods, then lines with a label and values under those periods.

    Working from word positions finds tables that have no ruled borders, which most filings do not.
    """
    lines = _lines(page)
    boxes = [fitz.Rect(min(w[0] for w in line), min(w[1] for w in line), max(w[2] for w in line), max(w[3] for w in line)) for line in lines]
    tables, above, group, heading = [], [], "", ""
    table, middles, gap, i = None, [], 0, 0
    while i < len(lines):
        text = _text(lines[i])
        if header := _header(lines, i):
            columns, middles, used = header
            near = [text, *(_text(line) for line in lines[i + 1:i + used + 3]), *reversed(above[-5:])]
            units = next((m[0] for t in near if (m := UNITS.search(t))), "")
            units = re.split(r"\s+(?=\d?Q\d|\d{1,2}-[A-Z]|20\d\d)", units)[0].strip("() ").replace("~", "₹")  # scans read ₹ as ~
            title = [t for t in above[-4:] if len(t.split()) <= 16 and not UNITS.search(t) and not NOT_A_TITLE.search(t) and not (SPAN.match(t) and len(t.split()) <= 6)]
            title = title[next((n for n, t in enumerate(title) if t.isupper()), 0):]  # capitals mark the real heading
            name = " ".join(title)[-160:]
            # "A. FINANCIAL RESULTS" could be any business, so a table also carries its page's subject.
            table = Table(name if subject in name else f"{subject}: {name}".strip(": "), units, columns, [], fitz.Rect(boxes[i]))
            for box in boxes[i:i + used]:
                table.box |= box
                table.lines.append(box)
            tables.append(table)
            above, group, heading, gap = [], "", "", 0
            i += used
            continue
        if table:
            if row := _row(lines[i], middles):
                label, values = row
                numbered = NUMBERING.match(label) or re.match(r"^\d{1,2}\s+(?=[A-Z])", label)
                label = label[numbered.end():] if numbered else label
                if label.lower().startswith("total") or (numbered and numbered[0][0].isdigit()):
                    group = heading = ""
                # "Basic" or "Others" means nothing without the plain heading above it.
                context = group or (heading if len(label.split()) < 3 or any(label == known for known, _ in table.rows) else "")
                table.rows.append((f"{context}: {label}" if context else label, values))
                table.box |= boxes[i]
                table.lines.append(boxes[i])
                gap = 0
                i += 1
                continue
            if re.fullmatch(r"(?:\([^()]*\)\s*)+", text):  # "(Audited) (Unaudited)" under the header
                i += 1
                continue
            # Two worded cells over the value columns are the header of another table, such as "Americas  Europe".
            named = [c for c in _cells(lines[i]) if c.middle > middles[0] - 0.4 * (middles[1] - middles[0]) and re.search(r"[A-Za-z]", c.text) and not re.search(r"\d", c.text)]
            # A few lines without values are sub-headings or wrapped labels, not the end of the table.
            if (len(named) < 2 or not table.rows) and gap < 4 and len(text.split()) <= 16:
                numbered = re.match(r"^\d{1,2}\.?\s+(?=[A-Z])", text)
                heading_text = text[numbered.end():] if numbered else text
                if numbered or heading_text.endswith(":") or (heading_text.isupper() and len(heading_text) > 3):
                    group = heading_text.rstrip(": ").strip()
                elif gap == 0 and table.rows and re.match(r"[a-z&]", text):
                    table.rows[-1] = (f"{table.rows[-1][0]} {text}", table.rows[-1][1])
                    table.lines.append(boxes[i])
                elif re.match(r"[A-Z]", text) and len(re.findall(r"\d[\d,.]*", text)) < 3:
                    heading = text
                gap += 1
            else:
                table = None
        above.append(text)
        i += 1
    return [t for t in tables if t.rows]


def period_order(name: str) -> tuple[str, int] | None:
    """What kind of period a column covers and its place in time. Only periods of one kind can be compared."""
    if match := re.fullmatch(r"Q([1-4]) (FY)?(\d{4})", name):
        return f"quarter{match[2] or ''}", int(match[3]) * 12 + int(match[1]) * 3
    if match := re.fullmatch(r"(?:(\w+) to )?(?:([A-Z][a-z]{2}) )?(\d{4})", name):
        return match[1] or "", int(match[3]) * 12 + (MONTHS.index(match[2].lower()) if match[2] else 0)
    return None


def to_number(value: str) -> float | None:
    digits = re.sub(r"[^\d.]", "", value)
    if not re.search(r"\d", digits) or digits.count(".") > 1:
        return None
    number = float(digits)
    return -number if "(" in value or value.lstrip("$€£₹").startswith(("-", "–", "—")) else number
