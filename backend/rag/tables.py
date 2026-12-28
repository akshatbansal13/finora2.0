"""Turns a PDF page into text blocks and financial tables."""
import re
from dataclasses import dataclass

import fitz

YEAR = re.compile(r"(?:FY)?(20\d\d)")
VALUE = re.compile(r"\(?-?[$€£₹]?\(?\d[\d,]*\.?\d*\)?%?\)?|[—–-]")
# Words that may sit next to the years in a header row, as in "Years ended September 27, 2025".
HEADER_WORD = re.compile(
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?|\d{1,2},?|years?|fiscal|ended|ending|months?|twelve|as|at|of|and|for|the"
    r"|line|item|change|%|\$|\(?in|millions?\)?|thousands?\)?|crores?\)?|particulars|notes?|note", re.I)
UNITS = re.compile(r"\(?\b(?:amounts |dollars |rupees |₹ |\$ )?in (?:\w+ )?(?:millions|thousands|billions|crores?|lakhs?)\b[^)\n]{0,80}\)?", re.I)


@dataclass
class Table:
    title: str
    units: str
    columns: list[str]
    rows: list[tuple[str, list[str]]]
    box: fitz.Rect


def _lines(page: fitz.Page) -> list[list[tuple]]:
    """Words grouped into visual lines by the height of their baseline, left to right."""
    lines: list[list[tuple]] = []
    for word in sorted(page.get_text("words"), key=lambda w: (w[3], w[0])):
        if lines and abs(lines[-1][0][3] - word[3]) < 3:
            lines[-1].append(word)
        else:
            lines.append([word])
    return [sorted(line) for line in lines]


def _tokens(line: list[tuple]) -> list[str]:
    """Line words, with symbols printed apart from their number joined back on: "$ 1,204" and "(35 )"."""
    tokens: list[str] = []
    glue = False
    for word in (w[4] for w in line):
        if tokens and (glue or word in (")", "%", ")%")):
            tokens[-1] += word
        else:
            tokens.append(word)
        glue = word in ("$", "€", "£", "₹", "(", "$(")
    return tokens


def _header(tokens: list[str]) -> list[str] | None:
    columns, others = [], 0
    for token in tokens:
        if year := YEAR.fullmatch(token.strip("(),")):
            columns.append(year[1])
        elif token.lower() == "change":
            columns.append("Change")
        elif not HEADER_WORD.fullmatch(token):
            others += 1
    return columns if len(set(columns) - {"Change"}) >= 2 and others <= 2 else None


def find_tables(page: fitz.Page) -> list[Table]:
    """Tables are a header line of years, then lines that end in one number per column.

    Working from word positions finds tables that have no ruled borders, which most filings do not.
    """
    tables, above, group = [], [], ""
    table = None
    gap = 0
    for line in _lines(page):
        tokens = _tokens(line)
        text = " ".join(tokens)
        box = fitz.Rect(line[0][:4])
        for word in line[1:]:
            box |= fitz.Rect(word[:4])

        if columns := _header(tokens):
            title = [t for t in above[-4:] if len(t.split()) <= 14]
            units = next((m[0] for t in [text, *reversed(above[-4:])] if (m := UNITS.search(t))), "")
            table = Table(" ".join(t for t in title if not UNITS.search(t))[-160:], units.strip("() "), columns, [], box)
            tables.append(table)
            above, group, gap = [], "", 0
            continue
        if table:
            count = len(table.columns)
            values, label = tokens[-count:], " ".join(tokens[:-count])
            if len(tokens) > count and all(VALUE.fullmatch(v) for v in values) and re.search("[A-Za-z]", label):
                if label.lower().startswith("total"):
                    group = ""
                table.rows.append((f"{group}: {label}" if group else label, values))
                table.box |= box
                gap = 0
                continue
            # A few number-free lines are sub-headings such as "Current assets:", not the end of the table.
            if gap < 2 and len(tokens) <= 8 and not re.search(r"\d", text):
                gap += 1
                group = text.rstrip(":") if text.endswith(":") else group
                above.append(text)
                continue
            table = None
        above.append(text)
    return [t for t in tables if t.rows]


def to_number(value: str) -> float | None:
    digits = re.sub(r"[^\d.]", "", value)
    if not re.search(r"\d", digits) or digits.count(".") > 1:
        return None
    number = float(digits)
    return -number if "(" in value or value.lstrip("$€£₹").startswith("-") else number
