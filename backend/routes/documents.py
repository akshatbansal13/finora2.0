from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.errors import AppError, NotFound
from backend.models import DocumentFact, UploadedDocument
from backend.rag.ingestion import ingest_pdf, remove_document
from backend.rag.retrieval import documents_named_in, search_documents
from backend.routes import ok
from backend.services.market_data import clean_ticker
from backend.services.research import answer_question
from backend.services.sec import import_filing

router = APIRouter(prefix="/documents", tags=["Documents"])
MAX_BYTES = 50 * 1024 * 1024


class QueryRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    document_id: int | None = None


class ImportRequest(BaseModel):
    ticker: str


def _document(db: Session, document_id: int) -> UploadedDocument:
    document = db.get(UploadedDocument, document_id)
    if not document:
        raise NotFound("Document not found.")
    return document


def _scope(db: Session, request: QueryRequest) -> list[int]:
    if not request.question.strip():
        raise AppError("Type a question first.")
    return [_document(db, request.document_id).id] if request.document_id else documents_named_in(db, request.question)


# Plain `def` routes run in a worker thread, so indexing a long filing does not freeze other requests.
@router.post("/upload")
def upload_document(
    file: UploadFile = File(...),
    company: str = Form(..., min_length=1, max_length=255),
    report_type: str = Form("Annual Report", max_length=100),
    ticker: str = Form(""),
    db: Session = Depends(get_db),
) -> dict:
    """Save a PDF and index it for search."""
    content = file.file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise AppError("This file is over the 50 MB limit.")
    if not content.startswith(b"%PDF-"):
        raise AppError("Only PDF files are supported.")
    result = ingest_pdf(content, file.filename or "document.pdf", company.strip(), report_type, db, clean_ticker(ticker) if ticker.strip() else None)
    return ok(result, "Document uploaded.")


@router.post("/import")
def import_document(request: ImportRequest, db: Session = Depends(get_db)) -> dict:
    """Fetch a US company's latest annual report from the SEC and index it."""
    return ok(import_filing(clean_ticker(request.ticker), db), "Filing imported.")


@router.post("/ask")
def ask_documents(request: QueryRequest, db: Session = Depends(get_db)) -> dict:
    """Answer a question from the uploaded documents, citing pages."""
    return ok(answer_question(db, request.question, _scope(db, request)))


@router.post("/query")
def query_documents(request: QueryRequest, db: Session = Depends(get_db)) -> dict:
    """The passages that best match a question, without an AI answer."""
    return ok([
        {"text": p["text"], "score": p["score"], "metadata": {k: p[k] for k in ("filename", "company", "document_id")} | {"page_number": p["page"]}}
        for p in search_documents(db, request.question, _scope(db, request))
    ])


@router.get("/")
def get_documents(db: Session = Depends(get_db)) -> dict:
    return ok([
        {"id": d.id, "filename": d.filename, "company": d.company, "ticker": d.ticker, "report_type": d.report_type,
         "upload_date": d.upload_date.isoformat() + "Z", "processed": d.processed}
        for d in db.query(UploadedDocument).order_by(UploadedDocument.upload_date.desc())
    ])


@router.get("/{doc_id}/file")
def get_file(doc_id: int, db: Session = Depends(get_db)) -> FileResponse:
    document = _document(db, doc_id)
    if not Path(document.file_path).is_file():
        raise NotFound("The original file is no longer stored.")
    return FileResponse(document.file_path, media_type="application/pdf", filename=document.filename, content_disposition_type="inline")


@router.get("/{doc_id}/facts")
def get_facts(doc_id: int, db: Session = Depends(get_db)) -> dict:
    """Every figure read from the document's tables."""
    _document(db, doc_id)
    facts = db.query(DocumentFact).filter(DocumentFact.document_id == doc_id).order_by(DocumentFact.id)
    return ok([{k: getattr(f, k) for k in ("table_title", "label", "period", "value", "page")} for f in facts])


@router.delete("/{doc_id}")
def delete_document(doc_id: int, db: Session = Depends(get_db)) -> dict:
    remove_document(db, _document(db, doc_id))
    return ok(message="Document deleted.")
