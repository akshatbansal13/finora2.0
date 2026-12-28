"""Rebuild the search index from the saved PDFs, after changing EMBEDDING_MODEL or upgrading: python -m backend.rag.reindex"""
from backend.database import SessionLocal, migrate
from backend.models import UploadedDocument
from backend.rag.ingestion import index_document

if __name__ == "__main__":
    migrate()
    with SessionLocal() as db:
        for record in db.query(UploadedDocument).all():
            try:
                result = index_document(db, record)
                print(f"{record.filename}: {result['chunks_created']} chunks, {result['tables']} tables")
            except Exception as e:
                db.rollback()
                print(f"{record.filename}: skipped, {e}")
