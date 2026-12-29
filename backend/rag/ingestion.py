import re
import textwrap
import uuid
from pathlib import Path

import fitz
from sqlalchemy.orm import Session

from backend.errors import AppError
from backend.models import DocumentChunk, DocumentFact, UploadedDocument
from backend.rag.store import prepare
from backend.rag.tables import Table, find_tables, page_subject, to_number

REPORTS = Path(__file__).parents[1] / "data" / "reports"
SECTION = re.compile(r"(?:PART\s+[IVX]+|item\s+\d+[A-C]?)\b\.?.{0,100}", re.I)
CHUNK_CHARS = 900
ROWS_PER_CHUNK = 5


def split_text(text: str) -> list[str]:
    """Pack whole sentences into chunks, repeating the last one so a fact is never cut from its context."""
    sentences = [s for p in re.split(r"\n\s*\n", text) for s in re.split(r"(?<=[.!?])\s+(?=[A-Z(\"“])", " ".join(p.split())) if s]
    # A run with no sentence breaks, such as a list, still has to fit.
    pieces = [part for s in sentences for part in textwrap.wrap(s, CHUNK_CHARS, break_on_hyphens=False)]
    chunks: list[str] = []
    current: list[str] = []
    for piece in pieces:
        if current and sum(map(len, current)) + len(piece) > CHUNK_CHARS:
            chunks.append(" ".join(current))
            current = current[-1:] if len(current[-1]) < CHUNK_CHARS // 4 else []
        current.append(piece)
    return chunks + ([" ".join(current)] if current else [])


def _markdown(table: Table) -> str:
    lines = [["Line item", *table.columns], ["---"] * (len(table.columns) + 1), *([label, *values] for label, values in table.rows)]
    return "\n".join(f"| {' | '.join(line)} |" for line in lines)


def read_pdf(document: fitz.Document, company: str, report_type: str) -> tuple[list[dict], list[dict]]:
    """Return search chunks and table facts.

    Numbers make tables hard to search, so a table is found by its title, years and row labels.
    The answer is then read from `text`, which always holds the complete table.
    """
    chunks, facts, section, subject = [], [], "", ""
    for number, page in enumerate(document, 1):
        subject = page_subject(page) or subject  # results often run on to a page with no heading
        tables = find_tables(page, subject)
        taken = [line for t in tables for line in t.lines]
        words = page.get_text("words") if tables else []
        prose = []
        for block in page.get_text("blocks"):
            text = block[4].strip()
            if block[6] != 0 or not text:
                continue
            if SECTION.fullmatch(heading := " ".join(text.split())):
                section = heading
            if any(fitz.Rect(block[:4]).intersects(t.box) for t in tables):
                # Keep whatever the tables did not use, such as footnotes and rows that could not be read safely.
                text = " ".join(w[4] for w in words if w[5] == block[5] and not any(fitz.Point((w[0] + w[2]) / 2, (w[1] + w[3]) / 2) in used for used in taken))
            if text:
                prose.append(text)
        source = f"[{company} | {report_type}{f' | {section}' if section else ''} | p.{number}]"

        for chunk in split_text("\n\n".join(prose)):
            chunks.append({"kind": "text", "page": number, "index": f"{company}. {chunk}", "text": f"{source}\n{chunk}"})
        for position, table in enumerate(tables):
            title = table.title or section
            parent = f"{source}\nTable: {title}{f' ({table.units})' if table.units else ''}\n{_markdown(table)}"
            years = [c for c in table.columns if "change" not in c.lower()]
            for start in range(0, len(table.rows), ROWS_PER_CHUNK):
                rows = table.rows[start:start + ROWS_PER_CHUNK]
                chunks.append({
                    "kind": "table", "page": number, "table": position, "about": f"{company} {title}", "columns": table.columns, "rows": rows,
                    "index": f"{company} {title} {', '.join(years)}: {'; '.join(label for label, _ in rows)}", "text": parent,
                })
            for label, values in table.rows:
                facts += [
                    {"table_title": title[:300], "label": label[:300], "period": period, "value": value, "page": number}
                    for period, raw in zip(table.columns, values)
                    if "change" not in period.lower() and (value := to_number(raw)) is not None
                ]
    return chunks, facts


def index_document(db: Session, record: UploadedDocument) -> dict:
    """Read, embed and store one saved document, replacing anything indexed for it before."""
    # Read into memory first: Windows cannot delete a rejected file that is still open.
    with fitz.open(stream=Path(record.file_path).read_bytes(), filetype="pdf") as document:
        chunks, facts = read_pdf(document, record.company, record.report_type)
        pages = len(document)
    if not chunks:
        raise AppError("This PDF has no readable text. Scanned documents need text recognition (OCR) first.")
    payloads = [{**c, "document_id": record.id, "company": record.company, "filename": record.filename} for c in chunks]
    document_id = record.id
    db.commit()  # embedding can take minutes, which is too long to hold a cloud database connection
    prepared = prepare(document_id, payloads)
    for table in (DocumentChunk, DocumentFact):
        db.query(table).filter(table.document_id == document_id).delete()
    db.add_all(prepared)
    db.add_all(DocumentFact(document_id=record.id, company=record.company, **f) for f in facts)
    record.processed = True
    db.commit()
    return {
        "id": record.id, "filename": record.filename, "company": record.company, "pages": pages,
        "chunks_created": len(chunks), "tables": len({(c["page"], c["table"]) for c in chunks if c["kind"] == "table"}),
    }


def ingest_pdf(file_bytes: bytes, filename: str, company: str, report_type: str, db: Session, ticker: str | None = None) -> dict:
    """Save and index a PDF. A failure leaves nothing behind."""
    REPORTS.mkdir(parents=True, exist_ok=True)
    path = REPORTS / f"{uuid.uuid4().hex}.pdf"  # never built from the uploaded name
    path.write_bytes(file_bytes)
    record = UploadedDocument(
        filename=Path(filename.replace("\\", "/")).name[-255:], company=company, ticker=ticker,
        report_type=report_type, file_path=str(path), processed=False,
    )
    try:
        db.add(record)
        db.commit()
        return index_document(db, record)
    except Exception as e:
        db.rollback()
        if record.id:
            remove_document(db, record)
        path.unlink(missing_ok=True)
        if isinstance(e, (fitz.FileDataError, fitz.EmptyFileError)):
            raise AppError("This file is damaged or is not a PDF.") from e
        raise


def remove_document(db: Session, record: UploadedDocument) -> None:
    """Delete a document, its file, and the passages and facts that cascade with it."""
    path = Path(record.file_path)
    db.delete(record)
    db.commit()
    if path.resolve().is_relative_to(REPORTS.resolve()):
        path.unlink(missing_ok=True)
