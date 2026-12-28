import re

import numpy as np
from qdrant_client import models
from sqlalchemy.orm import Session

from backend.models import DocumentFact, UploadedDocument
from backend.rag.embeddings import COLLECTION, embed, get_qdrant_client, in_documents, rerank, sparse, words

CANDIDATES = 20
MIN_SCORE = -8.0  # reranker score below which a passage has nothing to do with the question
SUFFIXES = re.compile(r"\b(?:incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|holdings?|group|the)\b\.?|[.,]", re.I)


def plain_name(company: str) -> str:
    """"Apple Inc." and "apple" are the same company."""
    return " ".join(SUFFIXES.sub(" ", company).lower().split())


def documents_for(db: Session, ticker: str, company: str = "") -> list[int]:
    """Processed documents about one company. Matching is exact, since the wrong filing is worse than none."""
    name = plain_name(company)
    return [
        d.id for d in db.query(UploadedDocument).filter(UploadedDocument.processed)
        if (d.ticker == ticker if d.ticker else name and plain_name(d.company) == name)
    ]


def documents_named_in(db: Session, question: str) -> list[int]:
    """Documents of the companies a question names, or every document when it names none."""
    documents = db.query(UploadedDocument).filter(UploadedDocument.processed).all()
    text = f" {' '.join(re.findall(r'[a-z0-9&]+', question.lower()))} "
    named = [
        d.id for d in documents
        if f" {' '.join(re.findall(r'[a-z0-9&]+', plain_name(d.company)))} " in text or (d.ticker and re.search(rf"\b{re.escape(d.ticker)}\b", question))
    ]
    return named or [d.id for d in documents]


def _merge(rankings: list[list], k: int = 60) -> list:
    """Reciprocal rank fusion."""
    scores, points = {}, {}
    for ranking in rankings:
        for rank, point in enumerate(ranking):
            scores[point.id] = scores.get(point.id, 0) + 1 / (k + rank + 1)
            points[point.id] = point
    return [points[i] for i in sorted(scores, key=scores.get, reverse=True)]


def _diversify(points: list, count: int, relevance: float = 0.7) -> list:
    """Maximal marginal relevance over an already ranked list: skip passages that repeat chosen ones."""
    pool, chosen = list(enumerate(points)), []
    vectors = [np.array(p.vector["dense"]) for p in points]
    while pool and len(chosen) < count:
        best = max(pool, key=lambda item: relevance * (1 - item[0] / len(points))
                   - (1 - relevance) * max((float(vectors[item[0]] @ vectors[c]) for c, _ in chosen), default=0))
        chosen.append(best)
        pool.remove(best)
    return [point for _, point in chosen]


def search_documents(question: str, document_ids: list[int], top_k: int = 5, min_score: float = MIN_SCORE) -> list[dict]:
    """Meaning and keyword search, merged, reranked and de-duplicated. Best passage first."""
    if not document_ids:
        return []
    shared = dict(filter=in_documents(document_ids), limit=CANDIDATES, with_payload=True, with_vector=["dense"])
    dense, keyword = get_qdrant_client().query_batch_points(COLLECTION, [
        models.QueryRequest(query=embed([question])[0], using="dense", **shared),
        models.QueryRequest(query=sparse(question, query=True), using="words", **shared),
    ])
    points = _merge([dense.points, keyword.points])[:CANDIDATES]
    if not points:
        return []
    scores = rerank(question, [p.payload["index"] for p in points])
    ranked = sorted((s, i) for i, s in enumerate(scores) if s >= min_score)[::-1]

    # Several chunks can point at the same table, which only needs to be read once.
    unique, seen = [], set()
    for score, i in ranked:
        if points[i].payload["text"] not in seen:
            seen.add(points[i].payload["text"])
            points[i].payload["score"] = score
            unique.append(points[i])
    return [p.payload for p in _diversify(unique[:15], top_k)]


def computed_changes(db: Session, question: str, passages: list[dict]) -> list[str]:
    """Year-on-year and overall changes for the table rows a question mentions, worked out here so the model does no arithmetic."""
    asked, lines = set(words(question)), []
    for passage in passages:
        if passage["kind"] != "table":
            continue
        rows: dict[tuple, dict[str, float]] = {}
        for fact in db.query(DocumentFact).filter(
            DocumentFact.document_id == passage["document_id"], DocumentFact.page == passage["page"]
        ).order_by(DocumentFact.id):
            if fact.table_title in passage["text"] and asked & set(words(fact.label)):
                rows.setdefault((fact.table_title, fact.label), {})[fact.period] = fact.value
        for (_, label), values in rows.items():
            periods = sorted(values)
            spans = list(zip(periods, periods[1:])) + ([(periods[0], periods[-1])] if len(periods) > 2 else [])
            for before, after in spans:
                if values[before] > 0:
                    change = values[after] - values[before]
                    lines.append(f"{passage['company']} {label}: {before} to {after} changed by {change:,.1f} ({change / values[before]:+.1%})")
    return list(dict.fromkeys(lines))[:12]
