"""Imports annual reports from SEC EDGAR."""
import fitz
import httpx
from bs4 import BeautifulSoup
from sqlalchemy.orm import Session

from backend.config import settings
from backend.errors import AppError, NotFound, Unavailable
from backend.models import UploadedDocument
from backend.rag.ingestion import ingest_pdf
from backend.services import cache

PAGE = fitz.paper_rect("letter")


def _get(url: str) -> httpx.Response:
    try:
        response = httpx.get(url, headers={"User-Agent": settings.SEC_USER_AGENT}, timeout=60, follow_redirects=True)
        response.raise_for_status()
        return response
    except httpx.HTTPError as e:
        raise Unavailable("The SEC website did not respond. Try again shortly.") from e


def html_to_pdf(html: str) -> bytes:
    """Lay a filing out as a PDF, so it goes through the same reader and gets page numbers to cite."""
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "ix:header"]):
        tag.decompose()
    pdf = fitz.open()
    page, y = None, 0.0

    def line(cells: list[str]) -> None:
        nonlocal page, y
        if page is None or y > PAGE.height - 50:
            page, y = pdf.new_page(width=PAGE.width, height=PAGE.height), 50.0
        first, *values = cells
        page.insert_text((50, y), first[:95], fontsize=8)
        for i, value in enumerate(values):
            page.insert_text((PAGE.width - 50 - 62 * (len(values) - i), y), value[:16], fontsize=8)
        y += 11

    def paragraph(text: str) -> None:
        nonlocal y
        words, row = text.split(), ""
        for word in words:
            if len(row) + len(word) > 110:
                line([row])
                row = ""
            row = f"{row} {word}".strip()
        if row:
            line([row])
        y += 6

    for node in soup.find_all(["p", "div", "table", "h1", "h2", "h3", "li"]):
        if node.find_parent("table") or (node.name != "table" and node.find(["p", "div", "table", "li"])):
            continue
        if node.name != "table":
            paragraph(node.get_text(" ", strip=True))
            continue
        for row in node.find_all("tr"):
            texts = [c.get_text(" ", strip=True) for c in row.find_all(["td", "th"])]
            cells = [""] if texts and not texts[0] else []  # keeps a row of years over its figures, not over the labels
            for cell in texts:
                if cells and (cell in (")", "%", ")%") or cells[-1] in ("$", "(", "$(")):
                    cells[-1] += cell  # filings put the currency sign and closing bracket in cells of their own
                elif cell:
                    cells.append(cell)
            if any(cells):
                line(cells)
        y += 6
    return pdf.tobytes()


def import_filing(ticker: str, db: Session) -> dict:
    if not settings.SEC_USER_AGENT:
        raise AppError("Set SEC_USER_AGENT in .env first. The SEC requires a name and contact email from automated clients.")
    companies = cache.get("sec:tickers")
    if not companies:
        companies = {c["ticker"]: [c["cik_str"], c["title"]] for c in _get("https://www.sec.gov/files/company_tickers.json").json().values()}
        cache.put("sec:tickers", companies, 86400)
    if ticker.replace(".", "-") not in companies:
        raise NotFound(f"{ticker} does not file with the SEC. Upload its annual report as a PDF instead.")
    cik, company = companies[ticker.replace(".", "-")]

    recent = _get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json").json()["filings"]["recent"]
    position = next((i for i, form in enumerate(recent["form"]) if form in ("10-K", "20-F")), None)
    if position is None:
        raise NotFound(f"No annual report found for {ticker}.")
    form, period = recent["form"][position], recent["reportDate"][position]
    filename = f"{ticker} {form} {period}.pdf"
    if db.query(UploadedDocument).filter(UploadedDocument.filename == filename, UploadedDocument.processed).first():
        raise AppError(f"{filename} is already in your documents.")
    accession = recent["accessionNumber"][position].replace("-", "")
    html = _get(f"https://www.sec.gov/Archives/edgar/data/{cik}/{accession}/{recent['primaryDocument'][position]}").text
    return ingest_pdf(html_to_pdf(html), filename, company, f"{form} {period[:4]}", db, ticker)
