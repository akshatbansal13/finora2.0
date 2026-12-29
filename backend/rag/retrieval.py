import re

import numpy as np
from sqlalchemy.orm import Session

from backend.models import DocumentFact, UploadedDocument
from backend.rag.embeddings import rerank, words
from backend.rag.store import candidates
from backend.rag.tables import period_order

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
        # By name too, since a company can have several listings. With another ticker the full name must match: Compass Group is not Compass, Inc.
        if d.ticker == ticker or (name and plain_name(d.company) == name and (not d.ticker or d.company.casefold() == company.casefold()))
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
    vectors = [np.array(p.embedding) for p in points]
    while pool and len(chosen) < count:
        best = max(pool, key=lambda item: relevance * (1 - item[0] / len(points))
                   - (1 - relevance) * max((float(vectors[item[0]] @ vectors[c]) for c, _ in chosen), default=0))
        chosen.append(best)
        pool.remove(best)
    return [point for _, point in chosen]


def _as_read(passage: dict, asked: set[str]) -> str:
    """What the reranker judges. A table is put as a sentence about its best matching row and period, since a list of row names scores poorly."""
    if passage["kind"] != "table":
        return passage["index"]
    shared = lambda text: len(asked & set(words(text)))
    label, values = max(passage["rows"], key=lambda row: (shared(row[0]), -len(row[0])))
    dated = [(shared(name), order[1], -i) for i, name in enumerate(passage["columns"]) if values[i] and (order := period_order(name))]
    if not shared(label) or not dated:
        return passage["index"]
    column = -max(dated)[2]
    return f"{passage['about']}. {label} was {values[column]} in {passage['columns'][column]}."


def search_documents(db: Session, question: str, document_ids: list[int], top_k: int = 5, min_score: float = MIN_SCORE) -> list[dict]:
    """Meaning and keyword search, merged, reranked and de-duplicated. Best passage first."""
    if not document_ids:
        return []
    points = _merge(candidates(db, question, document_ids, CANDIDATES))[:CANDIDATES]
    if not points:
        return []
    asked = set(words(question))
    scores = rerank(question, [_as_read(p.payload, asked) for p in points])
    ranked = sorted((s, i) for i, s in enumerate(scores) if s >= min_score)[::-1]

    # Several chunks can point at the same table, which only needs to be read once.
    unique, seen = [], set()
    for _, i in ranked:
        if points[i].payload["text"] not in seen:
            seen.add(points[i].payload["text"])
            unique.append(points[i])
    score_of = {points[i].id: score for score, i in ranked}
    return [{**p.payload, "score": score_of[p.id]} for p in _diversify(unique[:15], top_k)]


def computed_changes(db: Session, question: str, passages: list[dict]) -> list[str]:
    """Year-on-year and overall changes for the table rows a question mentions, worked out here so the model does no arithmetic."""
    asked, found = set(words(question)), []
    for passage in passages:
        if passage["kind"] != "table":
            continue
        rows: dict[tuple, dict[str, float]] = {}
        repeated = set()  # one label can name both a revenue and a cost row
        for fact in db.query(DocumentFact).filter(
            DocumentFact.document_id == passage["document_id"], DocumentFact.page == passage["page"]
        ).order_by(DocumentFact.id):
            if fact.table_title in passage["text"] and asked & set(words(fact.label)):
                key = (fact.table_title, fact.label)
                if fact.period in rows.setdefault(key, {}):
                    repeated.add(key)
                rows[key][fact.period] = fact.value
        for (_, label), values in ((key, values) for key, values in rows.items() if key not in repeated):
            kinds: dict[str, list[tuple[int, str]]] = {}
            for period in values:
                if order := period_order(period):
                    kinds.setdefault(order[0], []).append((order[1], period))
            spans = []
            for dated in map(sorted, kinds.values()):  # a quarter is never compared with a full year
                spans += zip(dated, dated[1:])
                spans += [(a, b) for a in dated for b in dated if b[0] - a[0] == 12 and (a, b) not in spans]
                if len(dated) > 2 and (dated[0], dated[-1]) not in spans:
                    spans.append((dated[0], dated[-1]))
            for (_, before), (_, after) in spans:
                if values[before] > 0:
                    change = values[after] - values[before]
                    found.append((len(asked & set(words(label))), f"{passage['company']} {label}: {before} to {after} changed by {change:,.1f} ({change / values[before]:+.1%})"))
    found.sort(key=lambda item: -item[0])  # rows sharing the most words with the question come first
    return list(dict.fromkeys(line for _, line in found))[:12]
