import os

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from backend.database import SessionLocal, migrate
from backend.models import DocumentChunk, UploadedDocument
from backend.rag import store

LINES = [
    (1, "Apple total net sales 2025"), (1, "Apple services revenue grew on subscriptions"), (1, "Apple supply risk in Asia"),
    (2, "Northvale total net sales 2025"), (2, "Northvale debt and credit facility"), (2, "Northvale battery sales sales sales"),
]
QUESTIONS = ["total net sales", "supply risk", "debt", "revenue from services", "zebra"]


def chunks():
    made = store.prepare(1, [{"index": line, "text": line} for _, line in LINES])
    for i, (chunk, (document, _)) in enumerate(zip(made, LINES), 1):
        chunk.id, chunk.document_id = i, document
    return made


def rankings(db):
    return [[[row.id for row in ranking] for ranking in store.candidates(db, q, ids, 3)] for q in QUESTIONS for ids in ([1, 2], [2])]


@pytest.fixture
def sqlite_rankings():
    migrate()
    with SessionLocal() as db:
        db.add_all(UploadedDocument(id=i, filename="a.pdf", company="A", report_type="10-K", file_path="a.pdf") for i in (1, 2))
        db.flush()
        db.add_all(chunks())
        db.flush()
        yield rankings(db)
        db.rollback()


def test_keyword_search_needs_a_shared_word_and_stays_in_scope(sqlite_rankings):
    everywhere, only_second = sqlite_rankings[0], sqlite_rankings[1]
    assert set(everywhere[1][:2]) == {1, 4}
    assert set(only_second[0] + only_second[1]) <= {4, 5, 6}
    assert sqlite_rankings[-1][1] == []  # nobody mentions a zebra


@pytest.mark.skipif(not os.environ.get("TEST_POSTGRES_URL"), reason="needs TEST_POSTGRES_URL")
def test_postgres_ranks_like_sqlite(sqlite_rankings):
    """Uses a temporary table and rolls back, so nothing is left in the database."""
    with create_engine(os.environ["TEST_POSTGRES_URL"]).connect() as connection, Session(connection) as db:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        connection.execute(text("CREATE TEMP TABLE document_chunks (id int, document_id int, model text, payload json, words jsonb, embedding vector)"))
        db.add_all(chunks())
        db.flush()
        found = rankings(db)
        assert [keyword for _, keyword in found] == [keyword for _, keyword in sqlite_rankings]
        # Below the best match these toy vectors tie, and rounding decides the order.
        assert [found[i][0][0] for i in (2, 4, 6)] == [sqlite_rankings[i][0][0] for i in (2, 4, 6)] == [3, 5, 2]
        assert db.query(DocumentChunk).filter_by(id=1).one().payload["text"] == LINES[0][1]
        connection.rollback()
