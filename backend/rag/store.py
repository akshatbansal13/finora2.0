"""Document passages, kept in the main database: pgvector and SQL on Postgres, plain Python on a local SQLite file."""
import math

import numpy as np
from sqlalchemy import Integer, JSON, text
from sqlalchemy.orm import Session

from backend.config import settings
from backend.models import DocumentChunk, Vector
from backend.rag.embeddings import embed, word_weights, words

# One round trip. BM25: `words` holds the term weights, and the rarity of each asked word is counted here.
_SEARCH = text("""
WITH asked AS (
    SELECT a.word, (SELECT count(*) FROM document_chunks d WHERE d.model = :model AND d.words ? a.word) AS n
    FROM unnest(CAST(:asked AS text[])) AS a(word)
), total AS (
    SELECT count(*) AS n FROM document_chunks WHERE model = :model
), ranked AS (
    (SELECT 0 AS source, id, row_number() OVER (ORDER BY embedding <=> CAST(:vector AS vector), id) AS place
     FROM document_chunks WHERE model = :model AND document_id = ANY(:ids) ORDER BY place LIMIT :count)
    UNION ALL
    (SELECT 1, c.id, row_number() OVER (ORDER BY sum(CAST(c.words ->> asked.word AS float8) * ln(1 + (total.n - asked.n + 0.5) / (asked.n + 0.5))) DESC, c.id) AS place
     FROM total, asked JOIN document_chunks c ON c.words ? asked.word
     WHERE c.model = :model AND c.document_id = ANY(:ids) GROUP BY c.id ORDER BY place LIMIT :count)
)
SELECT ranked.source, c.id, c.payload, c.embedding FROM ranked JOIN document_chunks c ON c.id = ranked.id ORDER BY ranked.source, ranked.place
""").columns(source=Integer, id=Integer, payload=JSON, embedding=Vector)


def prepare(document_id: int, chunks: list[dict]) -> list[DocumentChunk]:
    """Embed chunks. Each is searched by its `index` text and returned with its whole payload."""
    return [
        DocumentChunk(document_id=document_id, model=settings.EMBEDDING_MODEL, payload=chunk, words=word_weights(chunk["index"]), embedding=vector)
        for chunk, vector in zip(chunks, embed([c["index"] for c in chunks]))
    ]


def candidates(db: Session, question: str, document_ids: list[int], count: int) -> list[list]:
    """The closest passages by meaning and by keyword, each list best first."""
    vector, asked = embed([question])[0], sorted(set(words(question)))
    if db.get_bind().dialect.name == "postgresql":
        rows = db.execute(_SEARCH, {"model": settings.EMBEDDING_MODEL, "asked": asked, "vector": str(vector), "ids": document_ids, "count": count}).all()
        return [[r for r in rows if r.source == source] for source in (0, 1)]

    # shortcut: reads every passage, use Postgres for more than a few dozen documents
    everything = db.query(DocumentChunk).filter(DocumentChunk.model == settings.EMBEDDING_MODEL).order_by(DocumentChunk.id).all()
    chunks = [c for c in everything if c.document_id in document_ids]
    rarity = {w: math.log(1 + (len(everything) - n + 0.5) / (n + 0.5)) for w in asked for n in [sum(w in c.words for c in everything)]}
    meaning = {c.id: float(np.dot(c.embedding, vector)) for c in chunks}
    keyword = {c.id: sum(c.words[w] * rarity[w] for w in asked if w in c.words) for c in chunks}
    return [
        sorted(chunks, key=lambda c: -meaning[c.id])[:count],
        sorted((c for c in chunks if keyword[c.id]), key=lambda c: -keyword[c.id])[:count],
    ]
