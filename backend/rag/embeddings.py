"""Local models and the Qdrant store."""
import math
import re
import threading
import uuid
import zlib
from collections import Counter
from functools import lru_cache
from pathlib import Path

from qdrant_client import QdrantClient, models

from backend.config import settings

# Vectors from different models cannot be compared, so each model gets its own collection.
COLLECTION = "finora_" + re.sub(r"\W+", "_", settings.EMBEDDING_MODEL.split("/")[-1].lower())
AVERAGE_WORDS = 40  # typical length of the indexed text, used by BM25 length normalisation
_load = threading.RLock()


@lru_cache
def _embedder():
    # Imported on use: PyTorch takes most of a minute to load and would hold up startup.
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(settings.EMBEDDING_MODEL)


@lru_cache
def _reranker():
    from sentence_transformers import CrossEncoder
    return CrossEncoder(settings.RERANKER_MODEL)


@lru_cache
def _client() -> QdrantClient:
    if settings.QDRANT_URL:
        client = QdrantClient(url=settings.QDRANT_URL, api_key=settings.QDRANT_API_KEY, timeout=15)
    else:
        client = QdrantClient(path=str(Path(__file__).parents[1] / "data" / "qdrant"))
    if not client.collection_exists(COLLECTION):
        client.create_collection(
            COLLECTION,
            vectors_config={"dense": models.VectorParams(size=len(embed(["size"])[0]), distance=models.Distance.COSINE)},
            sparse_vectors_config={"words": models.SparseVectorParams(modifier=models.Modifier.IDF)},
        )
        if settings.QDRANT_URL:
            client.create_payload_index(COLLECTION, "document_id", models.PayloadSchemaType.INTEGER)
    return client


def get_qdrant_client() -> QdrantClient:
    with _load:
        return _client()


def warm_up() -> None:
    """Load everything ahead of the first question."""
    try:
        embed(["warm up"])
        rerank("warm up", ["warm up"])
        get_qdrant_client()
    except Exception as e:
        print(f"Document search is not ready: {e!r}")


def embed(texts: list[str]) -> list[list[float]]:
    with _load:
        model = _embedder()
    return model.encode(texts, normalize_embeddings=True, batch_size=32, show_progress_bar=False).tolist()


def rerank(question: str, texts: list[str]) -> list[float]:
    with _load:
        model = _reranker()
    return model.predict([(question, t) for t in texts], batch_size=8, show_progress_bar=False).tolist()


def words(text: str) -> list[str]:
    """Lower-case words with a plain plural stripped."""
    return [w[:-1] if len(w) > 3 and w.endswith("s") else w for w in re.findall(r"[a-z0-9&]+", text.lower())]


def sparse(text: str, query: bool = False) -> models.SparseVector:
    """BM25 term weights. Qdrant applies the inverse document frequency itself."""
    counts = Counter(words(text))
    length = sum(counts.values())
    weights: dict[int, float] = {}
    for word, n in counts.items():
        weight = 1.0 if query else n * 2.2 / (n + 1.2 * (0.25 + 0.75 * length / AVERAGE_WORDS))
        weights[zlib.crc32(word.encode())] = weight
    return models.SparseVector(indices=list(weights), values=list(weights.values()))


def store(chunks: list[dict]) -> None:
    """Each chunk is searched by its `index` text and returned with its whole payload."""
    client = get_qdrant_client()
    for start in range(0, len(chunks), 64):
        batch = chunks[start:start + 64]
        client.upsert(COLLECTION, [
            models.PointStruct(id=str(uuid.uuid4()), vector={"dense": vector, "words": sparse(chunk["index"])}, payload=chunk)
            for chunk, vector in zip(batch, embed([c["index"] for c in batch]))
        ])


def in_documents(document_ids: list[int]) -> models.Filter:
    return models.Filter(must=[models.FieldCondition(key="document_id", match=models.MatchAny(any=document_ids))])


def delete_vectors(document_id: int) -> None:
    get_qdrant_client().delete(COLLECTION, models.FilterSelector(filter=in_documents([document_id])))
