"""Local embedding and reranking models."""
import re
import threading
from collections import Counter
from functools import lru_cache

from backend.config import settings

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


def warm_up() -> None:
    """Load everything ahead of the first question."""
    try:
        embed(["warm up"])
        rerank("warm up", ["warm up"])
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


def word_weights(text: str) -> dict[str, float]:
    """BM25 term weights, without the rarity of each word, which changes as documents are added."""
    counts = Counter(words(text))
    length = sum(counts.values())
    return {word: n * 2.2 / (n + 1.2 * (0.25 + 0.75 * length / AVERAGE_WORDS)) for word, n in counts.items()}
