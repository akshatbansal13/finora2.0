"""Tests never touch the network, the real database or the real vector store."""
import os
import tempfile

os.environ["DATABASE_URL"] = "sqlite:///" + tempfile.mkdtemp().replace("\\", "/") + "/test.db"

from backend.config import settings  # noqa: E402

settings.REDIS_URL = settings.QDRANT_URL = settings.OPENROUTER_API_KEY = settings.SEC_USER_AGENT = None

import hashlib  # noqa: E402

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from qdrant_client import QdrantClient  # noqa: E402

from backend.errors import NotFound  # noqa: E402
from backend.rag import embeddings, ingestion, retrieval  # noqa: E402
from backend.services.market_data import MarketDataService  # noqa: E402

PRICES = {"AAPL": (100.0, 1.0, "USD"), "MSFT": (200.0, 1.0, "USD"), "INFY.NS": (1000.0, 0.01, "INR")}


def fake_embed(texts):
    """Word-overlap vectors: enough to rank by similarity without loading a model."""
    result = []
    for text in texts:
        vector = np.full(384, 1e-6)
        for word in embeddings.words(text):
            vector[int(hashlib.md5(word.encode()).hexdigest(), 16) % 384] += 1
        result.append((vector / np.linalg.norm(vector)).tolist())
    return result


def fake_rerank(question, texts):
    asked = set(embeddings.words(question))
    return [len(asked & set(embeddings.words(t))) - 1.0 for t in texts]


@pytest.fixture(autouse=True)
def offline(monkeypatch, tmp_path):
    def price(self, ticker):
        if ticker not in PRICES:
            raise NotFound(f"No price data found for {ticker}.")
        native, rate, currency = PRICES[ticker]
        return {"current_price": native * rate, "previous_close": native * rate * 0.99, "day_change_pct": 1.0, "session_date": pd.Timestamp.now("UTC").normalize().isoformat(), "native_price": native,
                "native_currency": currency, "exchange_rate": rate, "market_state": "OPEN"}

    monkeypatch.setattr(MarketDataService, "get_stock_price", price)
    monkeypatch.setattr(MarketDataService, "get_company_profile", lambda self, t: {"company_name": f"{t} Inc.", "currency": "USD", "sector": "Technology", "industry": "Devices", "market_cap": 1e12})
    monkeypatch.setattr(ingestion, "REPORTS", tmp_path / "reports")
    monkeypatch.setattr("backend.main.warm_up", lambda: None)
    for module in (embeddings, retrieval):
        monkeypatch.setattr(module, "embed", fake_embed)
        monkeypatch.setattr(module, "rerank", fake_rerank)
    memory = QdrantClient(":memory:")
    monkeypatch.setattr(embeddings, "QdrantClient", lambda **_: memory)
    embeddings._client.cache_clear()
    yield
    embeddings._client.cache_clear()


@pytest.fixture
def client():
    from backend.main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def portfolio(client):
    return client.post("/portfolio/", json={"name": "Test", "initial_balance": 1000}).json()["data"]["id"]
