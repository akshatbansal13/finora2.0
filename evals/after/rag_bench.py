"""Score the real ingestion and search code on labelled questions.

python evals/after/rag_bench.py <folder with doc0.pdf.. and hard.json> [question count]
"""
import json, os, statistics, sys, tempfile, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2]))
sys.stdout.reconfigure(encoding="utf-8")
os.environ.update(DATABASE_URL="sqlite:///" + tempfile.mkdtemp().replace("\\", "/") + "/t.db", QDRANT_URL="", REDIS_URL="")
from qdrant_client import QdrantClient
import backend.rag.embeddings as store

memory = QdrantClient(":memory:")
real = store.QdrantClient
store.QdrantClient = lambda **_: memory
from backend.database import SessionLocal, migrate
from backend.rag.ingestion import ingest_pdf
from backend.rag.retrieval import documents_named_in, search_documents

folder = Path(sys.argv[1])
questions = json.loads((folder / "hard.json").read_text())[: int(sys.argv[2]) if len(sys.argv) > 2 else None]
companies = list(dict.fromkeys(q["company"] for q in json.loads((folder / "hard.json").read_text())))
migrate()
db = SessionLocal()
for i, company in enumerate(companies):
    began = time.perf_counter()
    result = ingest_pdf((folder / f"doc{i}.pdf").read_bytes(), f"doc{i}.pdf", company, "10-K", db)
    print(result, f"{time.perf_counter() - began:.1f}s", flush=True)


def good(q, text):
    if q["company"] not in text or q["answer"] not in text:
        return False
    return q["kind"] == "text" or (q["label"].lower() in text.lower() and q["year"] in text)


search_documents("warm up", [1])
first, top5, times, size, lowest = [], [], [], [], []
for q in questions:
    began = time.perf_counter()
    found = search_documents(q["q"], documents_named_in(db, q["q"]))
    times.append((time.perf_counter() - began) * 1000)
    hits = [good(q, f["text"]) for f in found]
    first.append(bool(hits and hits[0])); top5.append(any(hits)); size.append(sum(len(f["text"]) for f in found))
    if any(hits): lowest.append(found[hits.index(True)]["score"])
    if not (hits and hits[0]): print("MISS" if not any(hits) else "not first", q["q"], "->", q["answer"])
times.sort()
print(json.dumps(dict(n=len(questions), first=round(statistics.mean(first), 3), recall5=round(statistics.mean(top5), 3),
    ms_p50=round(times[len(times) // 2]), ms_p95=round(times[int(len(times) * .95)]), context_chars=round(statistics.mean(size)),
    lowest_correct_scores=[round(s, 1) for s in sorted(lowest)[:6]])))
for q in ("What is the best pasta recipe?", "Who won the football world cup?", "How do I fix a flat bicycle tyre?", "What is the capital of France?"):
    print("off-topic", q, [round(f["score"], 1) for f in search_documents(q, [1, 2, 3, 4])])
